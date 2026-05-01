export interface AggregatedLevel {
    price: number;
    volume: number;
    strength: number;
    notionalUsd: number;
}

export interface AggregatedBook {
    bids: AggregatedLevel[];
    asks: AggregatedLevel[];
    timestamp: number;
}

export interface Candle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
}

export interface SelectedLevel {
    price: number;
    volume: number;
    notionalUsd: number;
}

export interface Segment {
    price: number;
    volume: number;
    startTime: number;
    lastUpdate: number;
    endTime?: number;
    type: 'bid' | 'ask';
    strength: number;
    notionalUsd: number;
    bucketIndex: number;
    isVisible: boolean;
    consumed?: boolean;
}

export type ThemeMode = 'dark' | 'light';
export type Language = 'EN' | 'CS';
export type CandleInterval = '5m' | '1h' | '4h' | '1d';

export interface ThemeColors {
    background: string;
    text: string;
    grid: string;
    border: string;
    panelBg: string;
    panelBorder: string;
}

export const THEMES: Record<ThemeMode, ThemeColors> = {
    dark: {
        background: '#000000',
        text: '#d1d4dc',
        grid: 'rgba(42, 46, 57, 0.5)',
        border: 'rgba(197, 203, 206, 0.8)',
        panelBg: '#111',
        panelBorder: '#333'
    },
    light: {
        background: '#ffffff',
        text: '#333333',
        grid: 'rgba(0, 0, 0, 0.05)',
        border: 'rgba(0, 0, 0, 0.1)',
        panelBg: '#f5f5f5',
        panelBorder: '#ddd'
    }
};

export const TRANSLATIONS = {
    EN: {
        title: 'BTCUSDT Depth Dashboard',
        bucketSize: 'Bucket Size',
        range: 'Range ($)',
        minNotional: 'Min Notional',
        timeframe: 'Timeframe',
        price: 'Price',
        volume: 'Volume',
        notional: 'Notional',
        connecting: 'Connecting',
        open: 'Open',
        closing: 'Closing',
        closed: 'Closed',
        uninstantiated: 'Uninstantiated',
        tooltipBucketSize: 'Groups nearby price levels into larger buckets to reduce noise.',
        tooltipRange: 'Limits the order book analysis to a price range around the current BTC price.',
        tooltipMinNotional: 'Shows only liquidity levels whose total USD value is above the selected threshold.',
        tooltipTimeframe: 'Changes the candle period shown on the chart. Larger timeframes show a wider market context.'
    },
    CS: {
        title: 'BTCUSDT Depth Dashboard',
        bucketSize: 'Velikost kroku',
        range: 'Rozsah ($)',
        minNotional: 'Minimalni hodnota',
        timeframe: 'Casovy ramec',
        price: 'Cena',
        volume: 'Objem',
        notional: 'Hodnota',
        connecting: 'Pripojovani',
        open: 'Otevreno',
        closing: 'Zavirani',
        closed: 'Zavreno',
        uninstantiated: 'Neinicializovano',
        tooltipBucketSize: 'Seskupuje blizke cenove urovne do vetsich celku, aby se snizil sum.',
        tooltipRange: 'Omezuje analyzu knihy objednavek na cenove pasmo kolem aktualni ceny BTC.',
        tooltipMinNotional: 'Zobrazuje pouze urovne likvidity, jejichz celkova hodnota v USD je vyssi nez zvoleny limit.',
        tooltipTimeframe: 'Meni periodu svicek v grafu. Vetsi casove ramce ukazuji sirsi kontext trhu.'
    }
};
