const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());

// Store devices and their connections
const devices = new Map();
const pairings = new Map();

// Generate pairing code
function generatePairingCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Device pairing
app.post('/api/pair/generate', (req, res) => {
  const { deviceId, deviceName } = req.body;
  const pairingCode = generatePairingCode();
  
  pairings.set(pairingCode, {
    deviceId,
    deviceName,
    timestamp: Date.now(),
    paired: false
  });
  
  setTimeout(() => pairings.delete(pairingCode), 30000); // 30 sec expiry
  
  res.json({ pairingCode, expiresIn: 30 });
});

app.post('/api/pair/connect', (req, res) => {
  const { pairingCode, parentId } = req.body;
  const pairing = pairings.get(pairingCode);
  
  if (!pairing) {
    return res.status(404).json({ error: 'Invalid or expired code' });
  }
  
  pairing.paired = true;
  pairing.parentId = parentId;
  
  devices.set(pairing.deviceId, {
    ...pairing,
    location: null,
    battery: 100,
    apps: [],
    status: 'online'
  });
  
  res.json({ success: true, device: devices.get(pairing.deviceId) });
});

// Get paired devices
app.get('/api/devices/:parentId', (req, res) => {
  const parentDevices = Array.from(devices.values())
    .filter(d => d.parentId === req.params.parentId);
  res.json(parentDevices);
});

// Remote commands
app.post('/api/command/lock', (req, res) => {
  const { deviceId } = req.body;
  io.to(deviceId).emit('command', { type: 'lock' });
  res.json({ success: true });
});

app.post('/api/command/screenshot', (req, res) => {
  const { deviceId } = req.body;
  io.to(deviceId).emit('command', { type: 'screenshot' });
  res.json({ success: true });
});

app.post('/api/command/block-app', (req, res) => {
  const { deviceId, appName, blocked } = req.body;
  io.to(deviceId).emit('command', { type: 'blockApp', appName, blocked });
  res.json({ success: true });
});

// Geofencing
app.post('/api/geofence/create', (req, res) => {
  const { deviceId, name, lat, lng, radius } = req.body;
  const device = devices.get(deviceId);
  if (!device) return res.status(404).json({ error: 'Device not found' });
  
  if (!device.geofences) device.geofences = [];
  device.geofences.push({ id: Date.now(), name, lat, lng, radius });
  
  res.json({ success: true, geofences: device.geofences });
});

// SOS Alert
app.post('/api/sos', (req, res) => {
  const { deviceId, location } = req.body;
  const device = devices.get(deviceId);
  if (!device) return res.status(404).json({ error: 'Device not found' });
  
  io.to(device.parentId).emit('sos', { deviceId, deviceName: device.deviceName, location, timestamp: Date.now() });
  res.json({ success: true });
});

// Activity logs
app.post('/api/activity', (req, res) => {
  const { deviceId, type, data } = req.body;
  const device = devices.get(deviceId);
  if (!device) return res.status(404).json({ error: 'Device not found' });
  
  if (!device.activities) device.activities = [];
  device.activities.push({ type, data, timestamp: Date.now() });
  
  // Keep only last 100 activities
  if (device.activities.length > 100) {
    device.activities = device.activities.slice(-100);
  }
  
  io.to(device.parentId).emit('activity', { deviceId, type, data, timestamp: Date.now() });
  res.json({ success: true });
});

// Get activities
app.get('/api/activity/:deviceId', (req, res) => {
  const device = devices.get(req.params.deviceId);
  if (!device) return res.status(404).json({ error: 'Device not found' });
  res.json(device.activities || []);
});

// Socket.IO connections
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  
  socket.on('register', (data) => {
    const { deviceId, type } = data;
    socket.join(deviceId);
    
    if (type === 'child') {
      const device = devices.get(deviceId);
      if (device) {
        device.status = 'online';
        device.socketId = socket.id;
      }
    }
  });
  
  socket.on('location-update', (data) => {
    const { deviceId, lat, lng, timestamp } = data;
    const device = devices.get(deviceId);
    if (device) {
      device.location = { lat, lng, timestamp };
      
      // Check geofences
      if (device.geofences) {
        device.geofences.forEach(fence => {
          const distance = getDistance(lat, lng, fence.lat, fence.lng);
          if (distance > fence.radius) {
            io.to(device.parentId).emit('geofence-alert', {
              deviceId,
              deviceName: device.deviceName,
              fence: fence.name,
              location: { lat, lng }
            });
          }
        });
      }
      
      io.to(device.parentId).emit('location-update', { deviceId, lat, lng, timestamp });
    }
  });
  
  socket.on('battery-update', (data) => {
    const { deviceId, level } = data;
    const device = devices.get(deviceId);
    if (device) {
      device.battery = level;
      io.to(device.parentId).emit('battery-update', { deviceId, level });
    }
  });
  
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    devices.forEach((device, deviceId) => {
      if (device.socketId === socket.id) {
        device.status = 'offline';
      }
    });
  });
});

// Calculate distance between two coordinates (in meters)
function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const Δφ = (lat2 - lat1) * Math.PI / 180;
  const Δλ = (lon2 - lon1) * Math.PI / 180;
  
  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) *
    Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  
  return R * c;
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
