import { OrderBook, OrderBookLevel, AggregatedBook, AggregatedLevel } from './types';

export class OrderBookManager {
    private bids: Map<number, number> = new Map();
    private asks: Map<number, number> = new Map();
    private lastUpdateId: number = 0;
    private buffer: any[] = [];
    private initialized: boolean = false;

    constructor() {}

    public init(snapshot: any) {
        this.lastUpdateId = snapshot.lastUpdateId;
        console.log(`Snapshot loaded. LastUpdateId=${this.lastUpdateId}, Bids=${snapshot.bids.length}, Asks=${snapshot.asks.length}`);
        
        // Clear existing
        this.bids.clear();
        this.asks.clear();

        // Populate from snapshot
        snapshot.bids.forEach((level: any[]) => {
            this.bids.set(parseFloat(level[0]), parseFloat(level[1]));
        });
        snapshot.asks.forEach((level: any[]) => {
            this.asks.set(parseFloat(level[0]), parseFloat(level[1]));
        });

        // Process buffer
        // Drop any event where u <= lastUpdateId
        // The first processed event should have U <= lastUpdateId+1 AND u >= lastUpdateId+1
        let processedCount = 0;
        
        // Find first valid event
        const firstValidIdx = this.buffer.findIndex(e => e.u > this.lastUpdateId);
        
        if (firstValidIdx !== -1) {
            const potentialFirst = this.buffer[firstValidIdx];
            if (potentialFirst.U <= this.lastUpdateId + 1 && potentialFirst.u >= this.lastUpdateId + 1) {
                // Good start
                const relevantEvents = this.buffer.slice(firstValidIdx);
                for (const event of relevantEvents) {
                    this.processUpdate(event);
                    processedCount++;
                }
            } else {
                console.warn(`Buffer gap detected! First buffered event U=${potentialFirst.U} > lastUpdateId+1=${this.lastUpdateId+1}`);
                // In production we might reset here, but we try to proceed
                const relevantEvents = this.buffer.slice(firstValidIdx);
                for (const event of relevantEvents) {
                    this.processUpdate(event);
                    processedCount++;
                }
            }
        }
        
        console.log(`Processed ${processedCount} buffered events.`);
        this.buffer = [];
        this.initialized = true;
    }

    public handleDepthUpdate(event: any) {
        if (!this.initialized) {
            this.buffer.push(event);
        } else {
            this.processUpdate(event);
        }
    }

    private processUpdate(event: any) {
        // Drop old events
        if (event.u <= this.lastUpdateId) return;

        // Gap check (optional for this demo but good for debug)
        if (event.U > this.lastUpdateId + 1) {
            // console.warn(`Gap in update! lastUpdateId=${this.lastUpdateId}, event.U=${event.U}`);
        }
        
        let bidsChanged = 0;
        let asksChanged = 0;

        // Update Bids
        for (const b of event.b) {
            const price = parseFloat(b[0]);
            const qty = parseFloat(b[1]);
            if (qty === 0) {
                this.bids.delete(price);
            } else {
                this.bids.set(price, qty);
            }
            bidsChanged++;
        }

        // Update Asks
        for (const a of event.a) {
            const price = parseFloat(a[0]);
            const qty = parseFloat(a[1]);
            if (qty === 0) {
                this.asks.delete(price);
            } else {
                this.asks.set(price, qty);
            }
            asksChanged++;
        }
        
        this.lastUpdateId = event.u;
        
        // Log occasionally (throttled logic is outside, but we can log here if needed, or rely on outer loop)
    }

    public getAggregated(bucketSizeVal: number, rangeUsdVal: number = 5000): AggregatedBook {
        const bucketSize = Number(bucketSizeVal);
        const rangeUsd = Number(rangeUsdVal);

        // Calculate mid price for range filtering
        let maxBidPrice = 0;
        let minAskPrice = Infinity;

        // Efficiently find best bid/ask without iterating everything if possible
        // But since we use Map, iteration is necessary. 
        // Optimization: just take the first few keys if we assume sorted insertion? No, map order is insertion order.
        // So we scan. It's fast enough for thousands of items.
        for (const p of this.bids.keys()) {
            if (p > maxBidPrice) maxBidPrice = p;
        }
        for (const p of this.asks.keys()) {
            if (p < minAskPrice) minAskPrice = p;
        }

        let minFilter = 0;
        let maxFilter = Infinity;
        
        if (maxBidPrice > 0 && minAskPrice !== Infinity) {
            const midPrice = (maxBidPrice + minAskPrice) / 2;
            
            // Use fixed USD range instead of percentage
            minFilter = midPrice - rangeUsd;
            maxFilter = midPrice + rangeUsd;
            
            console.log(`[DEBUG SERVER] Memory: Bids=${this.bids.size}, Asks=${this.asks.size}. Range: ${minFilter.toFixed(0)}-${maxFilter.toFixed(0)} (Mid: ${midPrice.toFixed(0)})`);
        }

        // Bucket logic
        const bucketedBids = new Map<number, { volume: number; notionalUsd: number }>();
        const bucketedAsks = new Map<number, { volume: number; notionalUsd: number }>();

        // Process Bids
        for (const [price, qty] of this.bids.entries()) {
            if (price < minFilter) continue; // Skip far out bids
            const bucketPrice = Math.floor(price / bucketSize) * bucketSize;
            const current = bucketedBids.get(bucketPrice) || { volume: 0, notionalUsd: 0 };
            current.volume += qty;
            current.notionalUsd += price * qty;
            bucketedBids.set(bucketPrice, current);
        }

        // Process Asks
        for (const [price, qty] of this.asks.entries()) {
            if (price > maxFilter) continue; // Skip far out asks
            const bucketPrice = Math.floor(price / bucketSize) * bucketSize; 
            const current = bucketedAsks.get(bucketPrice) || { volume: 0, notionalUsd: 0 };
            current.volume += qty;
            current.notionalUsd += price * qty;
            bucketedAsks.set(bucketPrice, current);
        }

        // Debug: Check if 67000 exists in aggregated buckets
        const debugPrice = 67000;
        const bidAt67000 = bucketedBids.get(debugPrice);
        if (bidAt67000) {
            console.log(`[DEBUG SERVER] Found BID at ${debugPrice}: Vol=${bidAt67000.volume.toFixed(2)}, Notional=${(bidAt67000.notionalUsd / 1000000).toFixed(2)}M`);
        } else {
            // Check nearby buckets if not exactly 67000
            for (const [p, data] of bucketedBids.entries()) {
                if (Math.abs(p - debugPrice) < bucketSize) {
                    console.log(`[DEBUG SERVER] Found NEARBY BID at ${p}: Vol=${data.volume.toFixed(2)}, Notional=${(data.notionalUsd / 1000000).toFixed(2)}M`);
                }
            }
        }

        // All buckets within range (By notionalUsd as it's more relevant for liquidity)
        const allBids = Array.from(bucketedBids.entries());
        const allAsks = Array.from(bucketedAsks.entries());
            
        // Debug: Log total buckets in range
        console.log(`[DEBUG SERVER] Buckets in range: Bids=${bucketedBids.size}, Asks=${bucketedAsks.size}`);

        // Calculate max volume for strength normalization
        let maxVol = 0;
        allBids.forEach(x => maxVol = Math.max(maxVol, x[1].volume));
        allAsks.forEach(x => maxVol = Math.max(maxVol, x[1].volume));

        const format = (list: [number, { volume: number; notionalUsd: number }][]): AggregatedLevel[] => {
            return list.map(([price, data]) => ({
                price,
                volume: data.volume,
                strength: maxVol > 0 ? data.volume / maxVol : 0,
                notionalUsd: data.notionalUsd
            }));
        };

        return {
            bids: format(allBids),
            asks: format(allAsks),
            timestamp: Date.now()
        };
    }
}
