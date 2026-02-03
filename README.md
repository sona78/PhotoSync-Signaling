# PhotoSync Signaling Server

WebRTC signaling server for PhotoSync. Coordinates peer-to-peer connections between Desktop and iOS devices.

## What This Does

- **Coordinates WebRTC connections** between Desktop and mobile devices
- **Manages rooms** for device pairing
- **Forwards signaling messages** (offers, answers, ICE candidates)
- **NO photo data passes through** - only signaling information

## Installation

```bash
npm install
```

## Running Locally

```bash
npm start
```

Server will start on port 3002 (or PORT environment variable).

## Endpoints

- `GET /health` - Health check
- `GET /stats` - Server statistics
- WebSocket connection on `/` for signaling

## Socket.IO Events

### Desktop Events:
- `create-room` - Create a new room for device pairing
- `signal` - Forward WebRTC signal to client
- `offer` - Send WebRTC offer to client
- `answer` - Send WebRTC answer to client
- `ice-candidate` - Send ICE candidate to client

### Client Events:
- `join-room` - Join an existing room
- `signal` - Forward WebRTC signal to desktop
- `offer` - Send WebRTC offer to desktop
- `answer` - Send WebRTC answer to desktop
- `ice-candidate` - Send ICE candidate to desktop

### Events from Server:
- `room-created` - Room successfully created
- `room-joined` - Successfully joined room
- `client-joined` - New client joined (sent to desktop)
- `client-disconnected` - Client disconnected (sent to desktop)
- `desktop-disconnected` - Desktop disconnected (sent to clients)
- `signal` - Forwarded signaling message
- `offer` - WebRTC offer from peer
- `answer` - WebRTC answer from peer
- `ice-candidate` - ICE candidate from peer
- `error` - Error message

## Deployment

### Deploy to Render.com (Free)

1. Push code to GitHub
2. Go to https://render.com
3. Click "New" → "Web Service"
4. Connect your GitHub repo
5. Configure:
   - Name: `photosync-signaling`
   - Environment: `Node`
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Plan: Free
6. Click "Create Web Service"

Your signaling server will be available at: `https://your-app.onrender.com`

### Deploy to Railway.app (Free $5 credit)

1. Install Railway CLI: `npm install -g @railway/cli`
2. Login: `railway login`
3. Deploy: `railway up`

### Deploy to Fly.io (Free tier)

```bash
# Install flyctl
curl -L https://fly.io/install.sh | sh

# Login
flyctl auth login

# Launch app
flyctl launch

# Deploy
flyctl deploy
```

## Environment Variables

- `PORT` - Server port (default: 3002)
- `NODE_ENV` - Environment (development/production)

## Security Notes

- This server only handles signaling
- No authentication required (uses room IDs as shared secret)
- No photo data passes through
- Consider adding rate limiting for production
- Consider adding authentication for enhanced security

## Monitoring

Check server health:
```bash
curl http://localhost:3002/health
```

Check statistics:
```bash
curl http://localhost:3002/stats
```

## Development

Run with auto-reload:
```bash
npm run dev
```

## Architecture

```
Desktop                  Signaling Server              iPhone
   |                            |                         |
   |--- create-room ----------->|                         |
   |<-- room-created ----------|                         |
   |                            |<----- join-room --------|
   |<-- client-joined ---------|                         |
   |                            |--- room-joined -------->|
   |                            |                         |
   |--- offer ----------------->|                         |
   |                            |--- offer -------------->|
   |                            |<----- answer -----------|
   |<-- answer ----------------|                         |
   |                            |                         |
   |--- ice-candidate --------->|                         |
   |                            |--- ice-candidate ------>|
   |                            |                         |
   └────────────── Direct WebRTC P2P Connection ─────────┘
                  (No more server involvement)
```

## Troubleshooting

**Connection fails:**
- Check firewall allows outbound connections on port 3002
- Verify signaling server is running (check /health)
- Check browser console for WebSocket errors

**Room not found:**
- Desktop must create room before client joins
- Room ID must match exactly
- Check server stats (/stats) to see active rooms

**Stale connections:**
- Server automatically cleans up rooms after 30 minutes
- Clients will be notified if desktop disconnects
