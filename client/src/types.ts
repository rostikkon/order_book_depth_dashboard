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
    startTime: number; // Unix timestamp (seconds)
    lastUpdate: number; // Unix timestamp (seconds)
    type: 'bid' | 'ask';
    strength: number;
    notionalUsd: number;
    
    // Identity & Visibility
    bucketIndex: number; 
    isVisible: boolean; // Hysteresis state
}

export type ThemeMode = 'dark' | 'light';
export type Language = 'EN' | 'CS';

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
        tooltipMinNotional: 'Shows only liquidity levels whose total USD value is above the selected threshold.'
    },
    CS: {
        title: 'BTCUSDT Depth Dashboard',
        bucketSize: 'Velikost kroku',
        range: 'Rozsah ($)',
        minNotional: 'Minimální hodnota',
        price: 'Cena',
        volume: 'Objem',
        notional: 'Hodnota',
        connecting: 'Připojování',
        open: 'Otevřeno',
        closing: 'Zavírání',
        closed: 'Zavřeno',
        uninstantiated: 'Neinicializováno',
        tooltipBucketSize: 'Seskupuje blízké cenové úrovně do větších celků, aby se snížil šum.',
        tooltipRange: 'Omezuje analýzu knihy objednávek na cenové pásmo kolem aktuální ceny BTC.',
        tooltipMinNotional: 'Zobrazuje pouze úrovně likvidity, jejichž celková hodnota v USD je vyšší než zvolený limit.'
    }
};
