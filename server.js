import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
const httpServer = createServer(app);

// Enable CORS for all origins
app.use(cors());

// Socket.IO server with CORS enabled
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  transports: ['websocket', 'polling'],
  // Increase timeouts to prevent premature disconnections
  pingTimeout: 120000,    // 2 minutes - how long to wait for pong before closing
  pingInterval: 60000,    // 1 minute - how often to send ping
  connectTimeout: 120000, // 2 minutes - connection handshake timeout
  upgradeTimeout: 60000   // 1 minute - transport upgrade timeout
});

// Store active rooms and connections
const rooms = new Map(); // roomId -> { desktop: socketId, clients: Set<socketId> }
const socketToRoom = new Map(); // socketId -> roomId
const socketRoles = new Map(); // socketId -> 'desktop' | 'client'

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    rooms: rooms.size,
    connections: io.sockets.sockets.size,
    uptime: process.uptime()
  });
});

// Stats endpoint
app.get('/stats', (req, res) => {
  const stats = {
    activeRooms: rooms.size,
    totalConnections: io.sockets.sockets.size,
    rooms: Array.from(rooms.entries()).map(([roomId, room]) => ({
      roomId,
      hasDesktop: !!room.desktop,
      clientCount: room.clients.size
    }))
  };
  res.json(stats);
});

io.on('connection', (socket) => {
  console.log(`[${new Date().toISOString()}] New connection: ${socket.id}, Transport: ${socket.conn.transport.name}`);

  // Desktop creates a room
  socket.on('create-room', ({ roomId, deviceToken }) => {
    console.log(`[${socket.id}] Creating room: ${roomId}`);

    // If room exists, disconnect old desktop
    if (rooms.has(roomId)) {
      const oldRoom = rooms.get(roomId);
      if (oldRoom.desktop) {
        const oldDesktop = io.sockets.sockets.get(oldRoom.desktop);
        if (oldDesktop) {
          oldDesktop.emit('replaced', { message: 'Desktop reconnected from another location' });
          oldDesktop.disconnect();
        }
      }
    }

    socket.join(roomId);
    rooms.set(roomId, {
      desktop: socket.id,
      clients: new Set(),
      deviceToken,
      createdAt: Date.now()
    });
    socketToRoom.set(socket.id, roomId);
    socketRoles.set(socket.id, 'desktop');

    socket.emit('room-created', { roomId });
    console.log(`[${socket.id}] Room created: ${roomId}`);
  });

  // Client joins a room
  socket.on('join-room', ({ roomId }) => {
    console.log(`[${socket.id}] Joining room: ${roomId}`);

    const room = rooms.get(roomId);
    if (!room) {
      socket.emit('error', { message: 'Room not found', code: 'ROOM_NOT_FOUND' });
      console.log(`[${socket.id}] Room not found: ${roomId}`);
      return;
    }

    if (!room.desktop) {
      socket.emit('error', { message: 'Desktop not connected', code: 'DESKTOP_OFFLINE' });
      console.log(`[${socket.id}] Desktop not connected for room: ${roomId}`);
      return;
    }

    socket.join(roomId);
    room.clients.add(socket.id);
    socketToRoom.set(socket.id, roomId);
    socketRoles.set(socket.id, 'client');

    // Notify desktop that a client joined
    const desktopSocket = io.sockets.sockets.get(room.desktop);
    if (desktopSocket) {
      desktopSocket.emit('client-joined', {
        clientId: socket.id,
        clientCount: room.clients.size
      });
    }

    socket.emit('room-joined', {
      roomId,
      desktopId: room.desktop
    });

    console.log(`[${socket.id}] Joined room: ${roomId}, clients: ${room.clients.size}`);
  });

  // Forward WebRTC signaling messages
  socket.on('signal', ({ to, signal, type }) => {
    const targetSocket = io.sockets.sockets.get(to);
    if (targetSocket) {
      targetSocket.emit('signal', {
        from: socket.id,
        signal,
        type
      });
      console.log(`[${socket.id}] Forwarded ${type || 'signal'} to ${to}`);
    } else {
      socket.emit('error', { message: 'Target not found', code: 'TARGET_NOT_FOUND' });
      console.log(`[${socket.id}] Target not found: ${to}`);
    }
  });

  // Forward ICE candidate
  socket.on('ice-candidate', ({ to, candidate }) => {
    const targetSocket = io.sockets.sockets.get(to);
    if (targetSocket) {
      targetSocket.emit('ice-candidate', {
        from: socket.id,
        candidate
      });
      console.log(`[${socket.id}] Forwarded ICE candidate to ${to}`);
    }
  });

  // Forward offer
  socket.on('offer', ({ to, offer }) => {
    const targetSocket = io.sockets.sockets.get(to);
    if (targetSocket) {
      targetSocket.emit('offer', {
        from: socket.id,
        offer
      });
      console.log(`[${socket.id}] Forwarded offer to ${to}`);
    }
  });

  // Forward answer
  socket.on('answer', ({ to, answer }) => {
    const targetSocket = io.sockets.sockets.get(to);
    if (targetSocket) {
      targetSocket.emit('answer', {
        from: socket.id,
        answer
      });
      console.log(`[${socket.id}] Forwarded answer to ${to}`);
    }
  });

  // Handle disconnect
  socket.on('disconnect', (reason) => {
    const roomId = socketToRoom.get(socket.id);
    const role = socketRoles.get(socket.id);
    console.log(`[${socket.id}] Disconnected - Reason: ${reason}, Role: ${role}, Room: ${roomId}`);

    if (roomId && rooms.has(roomId)) {
      const room = rooms.get(roomId);

      if (role === 'desktop' && room.desktop === socket.id) {
        // Desktop disconnected - notify all clients
        room.clients.forEach(clientId => {
          const clientSocket = io.sockets.sockets.get(clientId);
          if (clientSocket) {
            clientSocket.emit('desktop-disconnected', { roomId });
          }
        });

        // Clean up room
        rooms.delete(roomId);
        console.log(`[${socket.id}] Desktop disconnected, room ${roomId} deleted`);
      } else if (role === 'client') {
        // Client disconnected - notify desktop
        room.clients.delete(socket.id);

        if (room.desktop) {
          const desktopSocket = io.sockets.sockets.get(room.desktop);
          if (desktopSocket) {
            desktopSocket.emit('client-disconnected', {
              clientId: socket.id,
              clientCount: room.clients.size
            });
          }
        }

        console.log(`[${socket.id}] Client disconnected from room ${roomId}, remaining: ${room.clients.size}`);
      }
    }

    socketToRoom.delete(socket.id);
    socketRoles.delete(socket.id);
  });

  // Ping/pong for connection health
  socket.on('ping', () => {
    const role = socketRoles.get(socket.id);
    const roomId = socketToRoom.get(socket.id);
    console.log(`[${socket.id}] Heartbeat from ${role} in room ${roomId}`);
    socket.emit('pong', { timestamp: Date.now() });
  });
});

// Cleanup stale rooms every 5 minutes
setInterval(() => {
  const now = Date.now();
  const staleTimeout = 30 * 60 * 1000; // 30 minutes

  for (const [roomId, room] of rooms.entries()) {
    if (now - room.createdAt > staleTimeout) {
      // Check if desktop is still connected
      const desktopSocket = io.sockets.sockets.get(room.desktop);
      if (!desktopSocket) {
        console.log(`Cleaning up stale room: ${roomId}`);
        rooms.delete(roomId);
      }
    }
  }
}, 5 * 60 * 1000);

const PORT = process.env.PORT || 3002;

httpServer.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`PhotoSync Signaling Server`);
  console.log(`========================================`);
  console.log(`Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Stats: http://localhost:${PORT}/stats`);
  console.log(`========================================\n`);
});
