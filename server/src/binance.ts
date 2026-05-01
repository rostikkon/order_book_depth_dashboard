import WebSocket from 'ws';
import axios from 'axios';
import { EventEmitter } from 'events';
import { OrderBookManager } from './orderbook';
import { Candle, CandleInterval } from './types';

const CANDLE_INTERVALS: CandleInterval[] = ['5m', '1h', '4h', '1d'];
const CANDLE_STREAMS = CANDLE_INTERVALS.map(interval => `btcusdt@kline_${interval}`).join('/');
const BINANCE_WS_URL = `wss://stream.binance.com:9443/stream?streams=btcusdt@depth@100ms/btcusdt@aggTrade/${CANDLE_STREAMS}`;
const BINANCE_API_URL = 'https://api.binance.com/api/v3';

export class BinanceService extends EventEmitter {
    private ws: WebSocket | null = null;
    public orderBook: OrderBookManager;
    private shouldReconnect: boolean = true;
    private reconnectTimeout: NodeJS.Timeout | null = null;

    constructor() {
        super();
        this.orderBook = new OrderBookManager();
    }

    public start() {
        this.connect();
        this.fetchSnapshot();
    }

    private connect() {
        this.ws = new WebSocket(BINANCE_WS_URL);

        this.ws.on('open', () => {
            console.log('Connected to Binance WebSocket');
        });

        this.ws.on('message', (data: WebSocket.Data) => {
            try {
                const message = JSON.parse(data.toString());
                const stream = message.stream;
                const payload = message.data;

                if (stream.includes('depth')) {
                    // console.log(`Diff received: U=${payload.U}, u=${payload.u}`);
                    this.orderBook.handleDepthUpdate(payload);
                } else if (stream.includes('aggTrade')) {
                    this.emit('price', {
                        price: parseFloat(payload.p),
                        time: payload.T
                    });
                } else if (stream.includes('kline')) {
                    const k = payload.k;
                    const candle: Candle = {
                        time: Math.floor(k.t / 1000), // TV charts use seconds
                        open: parseFloat(k.o),
                        high: parseFloat(k.h),
                        low: parseFloat(k.l),
                        close: parseFloat(k.c)
                    };
                    this.emit('candle', {
                        interval: k.i as CandleInterval,
                        candle
                    });
                }
            } catch (err) {
                console.error('Error parsing WS message:', err);
            }
        });

        this.ws.on('close', () => {
            console.log('Binance WS closed');
            if (this.shouldReconnect) {
                this.scheduleReconnect();
            }
        });

        this.ws.on('error', (err) => {
            console.error('Binance WS error:', err);
        });
    }

    private scheduleReconnect() {
        if (this.reconnectTimeout) return;
        console.log('Scheduling reconnect in 5s...');
        this.reconnectTimeout = setTimeout(() => {
            this.reconnectTimeout = null;
            this.connect();
            this.fetchSnapshot(); // Re-fetch snapshot on reconnect
        }, 5000);
    }

    private async fetchSnapshot() {
        try {
            console.log('Fetching order book snapshot (limit=5000)...');
            const response = await axios.get(`${BINANCE_API_URL}/depth?symbol=BTCUSDT&limit=5000`);
            this.orderBook.init(response.data);
        } catch (err) {
            console.error('Error fetching snapshot:', err);
            // Retry snapshot if failed
            setTimeout(() => this.fetchSnapshot(), 5000);
        }
    }

    public async getHistoricalCandles(interval: CandleInterval = '5m'): Promise<Candle[]> {
        try {
            const response = await axios.get(`${BINANCE_API_URL}/klines?symbol=BTCUSDT&interval=${interval}&limit=300`);
            return response.data.map((k: any[]) => ({
                time: Math.floor(k[0] / 1000),
                open: parseFloat(k[1]),
                high: parseFloat(k[2]),
                low: parseFloat(k[3]),
                close: parseFloat(k[4])
            }));
        } catch (err) {
            console.error('Error fetching history:', err);
            return [];
        }
    }
}
