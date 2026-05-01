export interface OrderBookLevel {
    price: number;
    quantity: number;
}

export interface OrderBook {
    bids: Map<string, number>; // price -> quantity
    asks: Map<string, number>; // price -> quantity
    lastUpdateId: number;
}

export interface AggregatedLevel {
    price: number;
    volume: number;
    strength: number; // 0..1 relative to max volume in current view
    notionalUsd: number; // volume * price
}

export interface AggregatedBook {
    bids: AggregatedLevel[];
    asks: AggregatedLevel[];
    timestamp: number;
}

export interface Candle {
    time: number; // seconds (Unix timestamp)
    open: number;
    high: number;
    low: number;
    close: number;
}

export type CandleInterval = '5m' | '1h' | '4h' | '1d';
