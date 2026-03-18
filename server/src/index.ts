import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import cors from 'cors';
import http from 'http';
import { BinanceService } from './binance';

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const binance = new BinanceService();
binance.start();

const PORT = 3001;

// Store client preferences
interface ClientState {
    ws: WebSocket;
    bucketSize: number;
    rangeUsd: number;
}

const clients = new Set<ClientState>();

// Handle connection
wss.on('connection', async (ws) => {
    console.log('Client connected');
    
    const clientState: ClientState = {
        ws,
        bucketSize: 50, // default
        rangeUsd: 5000
    };
    clients.add(clientState);

    // Send initial history
    const history = await binance.getHistoricalCandles();
    ws.send(JSON.stringify({ type: 'history', data: history }));

    ws.on('message', (message) => {
        try {
            const msg = JSON.parse(message.toString());
            if (msg.type === 'config') {
                if (msg.bucketSize) clientState.bucketSize = msg.bucketSize;
                if (msg.rangeUsd) clientState.rangeUsd = msg.rangeUsd;
                // Force immediate update
                sendDepthUpdate(clientState);
            }
        } catch (e) {
            console.error('Invalid message from client', e);
        }
    });

    ws.on('close', () => {
        clients.delete(clientState);
        console.log('Client disconnected');
    });
});

// Broadcast high-frequency price updates immediately
binance.on('price', (data) => {
    const msg = JSON.stringify({ type: 'price', data });
    for (const client of clients) {
        if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(msg);
        }
    }
});

// Broadcast candle updates
binance.on('candle', (data) => {
    const msg = JSON.stringify({ type: 'candle', data });
    for (const client of clients) {
        if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(msg);
        }
    }
});

// Throttled Depth Broadcast
// We calculate aggregation per client based on their config
// To save CPU, we could cache common configs, but for now we iterate.
const sendDepthUpdate = (client: ClientState) => {
    if (client.ws.readyState === WebSocket.OPEN) {
        const depth = binance.orderBook.getAggregated(client.bucketSize, client.rangeUsd);
        client.ws.send(JSON.stringify({ type: 'depth', data: depth }));
    }
};

setInterval(() => {
    for (const client of clients) {
        sendDepthUpdate(client);
    }
}, 250); // 250ms throttle

// API Status
app.get('/status', (req, res) => {
    res.json({ status: 'ok', clients: clients.size });
});

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
