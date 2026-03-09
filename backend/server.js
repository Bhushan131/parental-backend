const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const { db } = require('./firebase-config');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: { 
    origin: "*", 
    methods: ["GET", "POST"],
    credentials: true
  }
});

app.use(cors({
  origin: "*",
  credentials: true
}));
app.use(express.json());

let devices = {
  'device_001': {
    id: 'device_001',
    name: 'iPhone 14',
    battery: 87,
    location: { lat: 37.7749, lng: -122.4194 },
    activeApp: 'TikTok',
    screenTime: '3h 45m',
    apps: ['TikTok', 'Instagram', 'YouTube']
  }
};

let pairingCodes = {};

function generateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

app.get('/api/devices', (req, res) => {
  res.json(Object.values(devices));
});

app.post('/api/block-app', (req, res) => {
  const { deviceId, appName } = req.body;
  console.log(`Blocked ${appName} on ${deviceId}`);
  res.json({ success: true });
});

app.post('/api/pair/generate', async (req, res) => {
  const { deviceId, deviceName } = req.body;
  const code = generateCode();
  const pairingData = { deviceId, deviceName, paired: false, timestamp: Date.now() };
  
  pairingCodes[code] = pairingData;
  
  if (db) {
    await db.collection('pairingCodes').doc(code).set(pairingData);
  }
  
  console.log(`Generated pairing code: ${code} for device: ${deviceId}`);
  res.json({ pairingCode: code });
});

app.get('/api/devices/check/:deviceId', (req, res) => {
  const device = Object.values(devices).find(d => d.id === req.params.deviceId);
  res.json({ paired: !!device });
});

app.post('/api/pair/verify', async (req, res) => {
  const { code } = req.body;
  let pairing = pairingCodes[code];
  
  if (db && !pairing) {
    const doc = await db.collection('pairingCodes').doc(code).get();
    pairing = doc.exists ? doc.data() : null;
  }
  
  if (!pairing) {
    return res.status(404).json({ error: 'Invalid code' });
  }
  
  const device = {
    id: pairing.deviceId,
    name: pairing.deviceName,
    battery: 100,
    location: { lat: 0, lng: 0 },
    activeApp: 'None',
    screenTime: '0m',
    apps: []
  };
  
  devices[pairing.deviceId] = device;
  pairing.paired = true;
  
  if (db) {
    await db.collection('devices').doc(pairing.deviceId).set(device);
    await db.collection('pairingCodes').doc(code).update({ paired: true });
  }
  
  console.log(`Device paired: ${pairing.deviceId}`);
  res.json({ success: true, device });
});

io.on('connection', (socket) => {
  console.log('Parent app connected:', socket.id);

  const interval = setInterval(() => {
    const deviceData = devices['device_001'];
    deviceData.battery = Math.max(10, deviceData.battery - Math.random() * 2);
    deviceData.location.lat += (Math.random() - 0.5) * 0.001;
    deviceData.location.lng += (Math.random() - 0.5) * 0.001;
    
    socket.emit('liveUpdate', deviceData);
  }, 2000);

  socket.on('disconnect', () => {
    clearInterval(interval);
    console.log('Parent app disconnected');
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on port ${PORT}`);
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`❌ Port ${PORT} is already in use. Trying port ${PORT + 1}...`);
    server.listen(PORT + 1, () => {
      console.log(`🚀 Server running on port ${PORT + 1}`);
    });
  } else {
    console.error('Server error:', err);
  }
});
