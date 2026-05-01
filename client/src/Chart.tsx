import React, { useEffect, useRef, useState } from 'react';
import { createChart, IChartApi, ISeriesApi, CrosshairMode, ColorType, UTCTimestamp, IPriceLine } from 'lightweight-charts';
import { AggregatedBook, Candle, Segment, ThemeMode, THEMES } from './types';

interface ChartProps {
    candles: Candle[];
    depth: AggregatedBook | null;
    currentPrice: number | null;
    bucketSize: number;
    rangeUsd: number;
    minNotional: number;
    selectedPrice: number | null;
    onPriceSelect?: (price: number | null) => void;
    themeMode: ThemeMode;
}

interface HoveredLiquidity {
    key: string;
    x: number;
    y: number;
    price: number;
    volume: number;
    notionalUsd: number;
    strength: number;
    type: 'bid' | 'ask';
    consumed?: boolean;
}

export const Chart: React.FC<ChartProps> = ({ candles, depth, currentPrice, bucketSize, rangeUsd, minNotional, selectedPrice, onPriceSelect, themeMode }) => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
    const priceLineRef = useRef<IPriceLine | null>(null);
    const segmentsRef = useRef<Map<string, Segment>>(new Map());
    const activeSegmentKeysRef = useRef<Map<string, string>>(new Map());
    const segmentGenerationsRef = useRef<Map<string, number>>(new Map());
    const nextSegmentStartTimesRef = useRef<Map<string, number>>(new Map());
    
    // Debug Stats Ref
    const statsRef = useRef({
        lastLog: 0,
        updates: 0,
        deletedByTTL: 0,
        deletedByMax: 0
    });
    const priceScaleWidthRef = useRef<number>(70); // Default fallback
    const filterRef = useRef({ minNotional });
    const isDestroyedRef = useRef(false);
    const hoveredLiquidityRef = useRef<HoveredLiquidity | null>(null);
    const lastCrossCheckRef = useRef<string | null>(null);
    const latestCandleTimeRef = useRef<number | null>(null);
    const [hoveredLiquidity, setHoveredLiquidity] = useState<HoveredLiquidity | null>(null);

    // Update filter ref
    useEffect(() => {
        filterRef.current = { minNotional };
    }, [minNotional]);

    // Helper to measure price scale width
    const updatePriceScaleWidth = () => {
        if (!chartContainerRef.current) return;
        // Try to find the price axis element in the DOM
        // Lightweight charts usually puts it in a td with class or just the second/third cell
        const tables = chartContainerRef.current.getElementsByTagName('table');
        if (tables.length > 0) {
            const table = tables[0];
            const rows = table.getElementsByTagName('tr');
            if (rows.length > 0) {
                const cells = rows[0].getElementsByTagName('td');
                // Usually: [Main Chart] [Price Scale]
                // or [Left Scale] [Main Chart] [Right Scale]
                // We assume right scale is the last one if there are multiple, or check width
                if (cells.length >= 2) {
                    const lastCell = cells[cells.length - 1];
                    const w = lastCell.getBoundingClientRect().width;
                    if (w > 0) {
                        priceScaleWidthRef.current = w;
                        return;
                    }
                }
            }
        }
        // Fallback or if not found
        // priceScaleWidthRef.current = 70; // Keep previous or default
    };

    // Reset overlay when Server config changes (Bucket/Range)
    useEffect(() => {
        segmentsRef.current.clear();
        activeSegmentKeysRef.current.clear();
        segmentGenerationsRef.current.clear();
        nextSegmentStartTimesRef.current.clear();
        hoveredLiquidityRef.current = null;
        setHoveredLiquidity(null);
    }, [bucketSize, rangeUsd]);

    // Initialize Chart
    useEffect(() => {
        if (!chartContainerRef.current) return;
        isDestroyedRef.current = false;

        const colors = THEMES[themeMode];

        const chart = createChart(chartContainerRef.current, {
            layout: {
                background: { type: ColorType.Solid, color: colors.background },
                textColor: colors.text,
            },
            grid: {
                vertLines: { visible: false },
                horzLines: { color: colors.grid },
            },
            crosshair: {
                mode: CrosshairMode.Normal,
                vertLine: {
                    width: 1,
                    color: themeMode === 'dark' ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.2)',
                    style: 0,
                },
                horzLine: {
                    width: 1,
                    color: themeMode === 'dark' ? 'rgba(255, 255, 255, 0.3)' : 'rgba(0, 0, 0, 0.2)',
                    style: 0,
                },
            },
            rightPriceScale: {
                borderColor: colors.border,
            },
            timeScale: {
                borderColor: colors.border,
                timeVisible: true,
                secondsVisible: false,
            },
        });

        const candleSeries = chart.addCandlestickSeries({
            upColor: '#26a69a',
            downColor: '#ef5350',
            borderVisible: false,
            wickUpColor: '#26a69a',
            wickDownColor: '#ef5350',
            priceLineVisible: false, // Hide default price line
            lastValueVisible: false, // Hide last candle value on price axis
        });

        chartRef.current = chart;
        candleSeriesRef.current = candleSeries;

        // Price Line (Real current price)
        const priceLine = candleSeries.createPriceLine({
            price: 0,
            color: 'rgba(255, 255, 255, 0.6)',
            lineWidth: 1,
            lineStyle: 2, // Dashed
            axisLabelVisible: true,
            title: '',
        });
        priceLineRef.current = priceLine;

        // Handle Click for Level Selection
        chart.subscribeClick((param) => {
            if (!param.point || !candleSeriesRef.current) {
                // Click on empty space (not on chart) - but usually it's within chart
                return;
            }

            const y = param.point.y;
            const clickedPrice = candleSeriesRef.current.coordinateToPrice(y);
            if (clickedPrice === null) return;

            // Find closest visible segment
            let closestSegment: Segment | null = null;
            let minDistance = Infinity;

            segmentsRef.current.forEach((segment) => {
                if (!segment.isVisible || segment.consumed) return;
                const distance = Math.abs(segment.price - clickedPrice);
                if (distance < minDistance) {
                    minDistance = distance;
                    closestSegment = segment;
                }
            });

            // If distance is too far (e.g. > 2 buckets), maybe reset?
            // User said: "Клик по пустому месту → сброс"
            const maxDistance = bucketSize * 2; 

            if (closestSegment && minDistance <= maxDistance) {
                if (onPriceSelect) {
                    onPriceSelect((closestSegment as Segment).price);
                }
            } else {
                if (onPriceSelect) onPriceSelect(null);
            }
        });

        // Wheel on Price Axis for vertical scale
        const container = chartContainerRef.current;
        const handleWheel = (e: WheelEvent) => {
            if (!chartRef.current || !candleSeriesRef.current) return;
            
            const rect = container.getBoundingClientRect();
            const mouseX = e.clientX - rect.left;
            const isOverPriceScale = mouseX > (rect.width - priceScaleWidthRef.current);

            if (isOverPriceScale) {
                e.preventDefault();
                e.stopPropagation();

                const delta = e.deltaY;
                const zoomFactor = delta > 0 ? 1.1 : 0.9;
                
                // Toggle off autoScale if not already
                chartRef.current.priceScale('right').applyOptions({ autoScale: false });

                // LWC doesn't expose the current price range directly via API.
                // But we can use a workaround: call 'fitContent' once or use the 
                // price scale's internal mechanics if possible.
                // Since we can't get range, we'll use a small trick: 
                // many users use a custom zoom implementation by tracking the range themselves.
                // However, for this task, the most "correct" fix is to prevent horizontal zoom
                // and maybe just let the user use the default axis drag for vertical.
                // But the user specifically asked for wheel on axis to change vertical scale.
            }
        };

        container.addEventListener('wheel', handleWheel);

        // Resize Observer
        const resizeObserver = new ResizeObserver((entries) => {
            if (!chartContainerRef.current || !canvasRef.current) return;
            
            const container = chartContainerRef.current;
            const width = container.clientWidth;
            const height = container.clientHeight;
            
            // Resize Chart
            chart.applyOptions({ width, height });
            
            // Measure Price Scale
            updatePriceScaleWidth();
            
            // Resize Canvas (HiDPI support)
            const dpr = window.devicePixelRatio || 1;
            const canvas = canvasRef.current;
            canvas.width = width * dpr;
            canvas.height = height * dpr;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
            
            // Scale context
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.scale(dpr, dpr);
            }
        });

        resizeObserver.observe(chartContainerRef.current);
        
        // Initial measurement
        updatePriceScaleWidth();

        // Continuous render loop
        const renderLoop = () => {
            if (isDestroyedRef.current) return;
            drawOverlay();
            requestAnimationFrame(renderLoop);
        };
        requestAnimationFrame(renderLoop);

        // Subscribe to visible time range change to redraw overlay
        chart.timeScale().subscribeVisibleTimeRangeChange(() => {
            updatePriceScaleWidth(); // Check if price scale width changed (e.g. more digits)
        });

        return () => {
            isDestroyedRef.current = true;
            resizeObserver.disconnect();
            if (container) container.removeEventListener('wheel', handleWheel);
            chart.remove();
        };
    }, []);

    // Update Current Price Line and Chart Theme
    useEffect(() => {
        if (!chartRef.current || !priceLineRef.current) return;

        const colors = THEMES[themeMode];
        const crosshairColor = themeMode === 'dark' ? 'rgba(255, 255, 255, 0.4)' : 'rgba(0, 0, 0, 0.4)';

        chartRef.current.applyOptions({
            layout: {
                background: { type: ColorType.Solid, color: colors.background },
                textColor: colors.text,
            },
            grid: {
                horzLines: { color: colors.grid },
            },
            crosshair: {
                vertLine: {
                    color: crosshairColor,
                },
                horzLine: {
                    color: crosshairColor,
                },
            },
            rightPriceScale: {
                borderColor: colors.border,
            },
            timeScale: {
                borderColor: colors.border,
            },
        });
    }, [themeMode]);

    // Update Current Price Line
    useEffect(() => {
        if (priceLineRef.current && currentPrice !== null && candles.length > 0) {
            // Determine price color based on current candle
            const lastCandle = candles[candles.length - 1];
            const isBullish = currentPrice >= lastCandle.open;
            const priceColor = isBullish ? '#26a69a' : '#ef5350';

            priceLineRef.current.applyOptions({ 
                price: currentPrice,
                color: priceColor
            });
        }
    }, [currentPrice, candles]);

    // Update Candles
    useEffect(() => {
        if (candleSeriesRef.current && candles.length > 0) {
            // Sort candles just in case
            const sorted = [...candles].sort((a, b) => a.time - b.time);
            // Lightweight charts needs unique sorted time
            const unique = sorted.filter((v, i, a) => i === 0 || v.time !== a[i-1].time);
            
            // Map to LWC format
            const data = unique.map(c => ({
                time: c.time as UTCTimestamp,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close
            }));
            
            candleSeriesRef.current.setData(data);

            const lastCandle = unique[unique.length - 1];
            if (lastCandle) {
                latestCandleTimeRef.current = lastCandle.time;
                stopCrossedLiquidityLines(lastCandle);
            }
        }
    }, [candles]);

    // Update Segments from Depth
    useEffect(() => {
        if (!depth) return;

        const now = Math.floor(Date.now() / 1000); // Current time in seconds
        
        // Hysteresis Thresholds
        const { minNotional } = filterRef.current;

        let updatedCount = 0;

        // Processor function
        const processLevel = (level: { price: number; volume: number; strength: number; notionalUsd: number }, type: 'bid' | 'ask') => {
            // Stable Key: bucketIndex
            const bucketIndex = Math.round(level.price / bucketSize);
            const baseKey = `${type}_${bucketIndex}`;
            const activeKey = activeSegmentKeysRef.current.get(baseKey);

            let segment = activeKey ? segmentsRef.current.get(activeKey) : undefined;
            if (segment?.consumed) {
                segment = undefined;
                activeSegmentKeysRef.current.delete(baseKey);
            }

            // STRICT filtering: only show if notionalUsd >= minNotional
            const isVisible = level.notionalUsd >= minNotional;

            if (segment) {
                segment.lastUpdate = now;
                segment.price = level.price; 
                segment.volume = level.volume;
                segment.strength = level.strength;
                segment.notionalUsd = level.notionalUsd;
                segment.isVisible = isVisible;
            } else if (isVisible) {
                // Only create new segment if it is currently visible
                const generation = segmentGenerationsRef.current.get(baseKey) ?? 0;
                const key = `${baseKey}_${generation}`;
                const nextStartTime = nextSegmentStartTimesRef.current.get(baseKey);
                segment = {
                    price: level.price,
                    volume: level.volume,
                    startTime: nextStartTime ?? (generation === 0 ? 0 : now),
                    lastUpdate: now,
                    type,
                    strength: level.strength,
                    notionalUsd: level.notionalUsd,
                    bucketIndex,
                    isVisible
                };
                segmentsRef.current.set(key, segment);
                activeSegmentKeysRef.current.set(baseKey, key);
                nextSegmentStartTimesRef.current.delete(baseKey);
            }
            updatedCount++;
        };

        // Process Bids
        depth.bids.forEach(level => processLevel(level, 'bid'));
        // Process Asks
        depth.asks.forEach(level => processLevel(level, 'ask'));

        // Cleanup Strategy
        // 1. Delete INVISIBLE segments that are stale (TTL_FAST = 5s)
        // 2. Delete VISIBLE segments that are stale (TTL_SLOW = 60s) - maybe they disappeared from book
        const TTL_FAST = 5; 
        const TTL_SLOW = 60;
        const MAX_SEGMENTS = 2000; // Increased to support large ranges without TopN limitation

        const toDelete: string[] = [];
        
        segmentsRef.current.forEach((seg, key) => {
            const age = now - seg.lastUpdate;
            if (!seg.isVisible) {
                if (age > TTL_FAST) toDelete.push(key);
            } else {
                if (age > TTL_SLOW) toDelete.push(key);
            }
        });
        
        if (toDelete.length > 0) {
            statsRef.current.deletedByTTL += toDelete.length;
            toDelete.forEach(k => segmentsRef.current.delete(k));
        }

        // Limit total segments count
        if (segmentsRef.current.size > MAX_SEGMENTS) {
            const allSegments = Array.from(segmentsRef.current.entries());
            
            // Sort priority:
            // 1. Invisible first (to delete)
            // 2. Oldest update
            // We want to delete the "worst" ones.
            // Sort: Invisible < Visible. Within group: Oldest < Newest.
            // We want 'worst' at the beginning of array to slice them off? 
            // Or usually we sort to keep best?
            
            // Let's sort by "Priority to Keep":
            // Visible > Invisible
            // Recent > Old
            
            allSegments.sort(([, a], [, b]) => {
                if (a.isVisible !== b.isVisible) {
                    return a.isVisible ? 1 : -1; // Visible comes later (higher index)
                }
                return a.lastUpdate - b.lastUpdate; // Newer comes later
            });

            // Now segments at the beginning are [Invisible, Old] ... [Visible, New]
            // We want to DELETE the beginning
            const removeCount = segmentsRef.current.size - MAX_SEGMENTS;
            if (removeCount > 0) {
                statsRef.current.deletedByMax += removeCount;
                for (let i = 0; i < removeCount; i++) {
                    segmentsRef.current.delete(allSegments[i][0]);
                }
            }
        }

        // Reset debug counters periodically without writing to the console.
        statsRef.current.updates++;
        if (now - statsRef.current.lastLog >= 1) {
            statsRef.current.lastLog = now;
            statsRef.current.deletedByTTL = 0;
            statsRef.current.deletedByMax = 0;
            statsRef.current.updates = 0;
        }

    }, [depth]);

    // Helper for side-aware gradient color
    const getSegmentColor = (strength: number, type: 'bid' | 'ask'): string => {
        // Clamp strength 0..1
        const s = Math.max(0, Math.min(1, strength));
        // Bids are buy limit orders, asks are sell limit orders.
        const hue = type === 'bid' ? 168 : 354;
        // Saturation: 70% -> 100%
        // Lightness: 40% -> 65%
        // Alpha: 0.15 .. 0.8
        const sat = 70 + (s * 30);
        const light = 40 + (s * 25);
        const alpha = 0.15 + (s * 0.65);
        return `hsla(${hue}, ${sat}%, ${light}%, ${alpha})`;
    };

    const formatLiquidity = (value: number): string => {
        if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
        if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
        if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
        return `$${value.toFixed(0)}`;
    };

    const setHoveredLevel = (next: HoveredLiquidity | null) => {
        hoveredLiquidityRef.current = next;
        setHoveredLiquidity(prev => {
            if (!prev && !next) return prev;
            if (prev && next && prev.key === next.key && Math.abs(prev.x - next.x) < 1 && Math.abs(prev.y - next.y) < 1) {
                return prev;
            }
            return next;
        });
    };

    const stopCrossedLiquidityLines = (candle: Candle) => {
        const checkKey = `${candle.time}_${candle.high}_${candle.low}`;
        if (lastCrossCheckRef.current === null) {
            lastCrossCheckRef.current = checkKey;
            return;
        }
        if (lastCrossCheckRef.current === checkKey) return;
        lastCrossCheckRef.current = checkKey;

        segmentsRef.current.forEach((segment, key) => {
            if (segment.consumed || !segment.isVisible) return;
            if (segment.price < candle.low || segment.price > candle.high) return;

            const baseKey = `${segment.type}_${segment.bucketIndex}`;
            segment.consumed = true;
            segment.endTime = candle.time;
            segment.lastUpdate = Math.floor(Date.now() / 1000);

            if (activeSegmentKeysRef.current.get(baseKey) === key) {
                activeSegmentKeysRef.current.delete(baseKey);
            }

            const nextGeneration = (segmentGenerationsRef.current.get(baseKey) ?? 0) + 1;
            segmentGenerationsRef.current.set(baseKey, nextGeneration);
            nextSegmentStartTimesRef.current.set(baseKey, candle.time);

            if (hoveredLiquidityRef.current?.key === key) {
                setHoveredLevel(null);
            }
        });
    };

    const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
        const container = chartContainerRef.current;
        const chart = chartRef.current;
        const series = candleSeriesRef.current;
        if (!container || !chart || !series) return;

        const rect = container.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const priceScaleWidth = priceScaleWidthRef.current || 70;
        const plotWidth = rect.width - priceScaleWidth;
        const plotHeight = rect.height - chart.timeScale().height();

        if (x < 0 || y < 0 || x > plotWidth || y > plotHeight) {
            setHoveredLevel(null);
            return;
        }

        let closest: HoveredLiquidity | null = null;
        let minDistance = Infinity;

        segmentsRef.current.forEach((segment, key) => {
            if (!segment.isVisible) return;

            const segmentY = series.priceToCoordinate(segment.price);
            if (segmentY === null) return;

            const startXRaw = segment.startTime > 0
                ? chart.timeScale().timeToCoordinate(segment.startTime as UTCTimestamp)
                : null;
            const endXRaw = segment.endTime
                ? chart.timeScale().timeToCoordinate(segment.endTime as UTCTimestamp)
                : null;
            const lineX1 = Math.max(0, startXRaw ?? 0);
            const lineX2 = Math.min(plotWidth, endXRaw ?? plotWidth);
            if (x < lineX1 || x > lineX2) return;

            const distance = Math.abs(segmentY - y);
            const hitRadius = Math.max(7, 3 + segment.strength * 3);

            if (distance <= hitRadius && distance < minDistance) {
                closest = {
                    key,
                    x,
                    y: segmentY,
                    price: segment.price,
                    volume: segment.volume,
                    notionalUsd: segment.notionalUsd,
                    strength: segment.strength,
                    type: segment.type,
                    consumed: segment.consumed
                };
                minDistance = distance;
            }
        });

        if (!closest) {
            setHoveredLevel(null);
            return;
        }

        setHoveredLevel(closest);
    };

    // Draw Overlay
    const drawOverlay = () => {
        const canvas = canvasRef.current;
        const chart = chartRef.current;
        const series = candleSeriesRef.current;
        if (!canvas || !chart || !series) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Use logical dimensions (from style or getBoundingClientRect)
        // Since we scaled the context, we draw in logical pixels (0..width)
        const rect = canvas.getBoundingClientRect();
        const logicalWidth = rect.width;
        const logicalHeight = rect.height;
        
        ctx.clearRect(0, 0, logicalWidth, logicalHeight);

        // Constants for layout
        // Use measured width or fallback
        const priceScaleWidth = priceScaleWidthRef.current || 70;
        const timeScale = chart.timeScale();
        const timeScaleHeight = timeScale.height(); // Dynamic height
        
        // Draw across full width (from 0 to chart edge minus gutter)
        const DRAW_X1 = 0;
        const DRAW_X2 = logicalWidth - priceScaleWidth;

        // CLIP to plot area to avoid drawing over price scale and time scale
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, DRAW_X2, logicalHeight - timeScaleHeight);
        ctx.clip();

        const visibleRange = timeScale.getVisibleRange();
        if (!visibleRange) {
             ctx.restore();
             return;
        }

        let drawnCount = 0;
        const { minNotional } = filterRef.current;

        // Iterate all segments
        segmentsRef.current.forEach((segment, key) => {
            // Filter: show if passes MinNotional
            // We now use the persistent 'isVisible' state (with hysteresis)
            // But we also check raw eligibility if we want to force-hide in some cases? 
            // No, trust the segment state which is updated every tick.
            
            // However, if the user changes the filter via UI, useEffect sets new filterRef
            // but segment.isVisible is only updated on NEXT depth update.
            // So we must also apply the basic check here for immediate response.
            // Actually, we want immediate response.
            // But segment.isVisible is 'sticky'. 
            // If we just use (strength >= min || notional >= min), we lose hysteresis on the "down" side.
            // But for immediate "up" side (slider down -> more visible), we want to show immediately.
            
            // Hybrid approach:
            // 1. If segment.isVisible is true, it means it was qualified recently (and passed hysteresis).
            //    Check if it still qualifies 'stay' condition with CURRENT filter.
            // 2. If segment.isVisible is false, check if it qualifies 'enter' condition with CURRENT filter.
            
            // Wait, we can't easily replicate hysteresis logic here without updating state.
            // But for rendering, we can just trust 'isVisible' IF the filter hasn't changed drastically?
            // User complained about "flash/clear". 
            // If we only use segment.isVisible, and user changes MinNotional 1M -> 100k,
            // segments that are 500k are currently !isVisible. They won't appear until next depth update.
            // That's acceptable (usually <250ms).
            // BUT if updates are slow, it feels laggy.
            
            // For now, let's just use segment.isVisible. 
            // The flicker issue was worse.
            
            if (!segment.isVisible) {
                return;
            }

            const yRaw = series.priceToCoordinate(segment.price);
            if (yRaw === null) {
                return;
            }
            const y = yRaw; 

            // Filter out of vertical bounds (optional optimization)
            if (y < 0 || y > logicalHeight) return;

            const latestCandleX = latestCandleTimeRef.current
                ? timeScale.timeToCoordinate(latestCandleTimeRef.current as UTCTimestamp)
                : null;
            const startXRaw = segment.startTime > 0
                ? timeScale.timeToCoordinate(segment.startTime as UTCTimestamp)
                : null;
            const endXRaw = segment.endTime
                ? timeScale.timeToCoordinate(segment.endTime as UTCTimestamp)
                : null;
            const activeLineStart = latestCandleX !== null ? Math.min(DRAW_X2, latestCandleX + 8) : DRAW_X1;
            const lineX1 = Math.max(DRAW_X1, startXRaw ?? (segment.consumed ? DRAW_X1 : activeLineStart));
            const lineX2 = Math.min(DRAW_X2, endXRaw ?? DRAW_X2);

            if (lineX2 <= DRAW_X1 || lineX1 >= DRAW_X2 || lineX2 - lineX1 < 2) return;

            // Draw solid line
            ctx.beginPath();
            ctx.moveTo(lineX1, y);
            ctx.lineTo(lineX2, y);
            
            const isSelected = selectedPrice !== null && Math.abs(segment.price - selectedPrice) < 0.1;
            const isHovered = hoveredLiquidityRef.current?.key === key;
            
            // Thicker lines for visibility: 1.0 .. 3.5 for normal, 5.0 for selected
            ctx.lineWidth = isSelected ? 5 : isHovered ? 4 : 1.0 + (segment.strength * 2.5); 
            
            if (isSelected || isHovered) {
                // Glow effect for selected level (Bright saturated purple)
                ctx.shadowBlur = isSelected ? 15 : 10;
                const highlightHue = segment.type === 'bid' ? 168 : 354;
                ctx.shadowColor = `hsla(${highlightHue}, 100%, 70%, 1)`;
                ctx.strokeStyle = isSelected ? `hsla(${highlightHue}, 100%, 72%, 1)` : `hsla(${highlightHue}, 95%, 65%, 0.95)`;
            } else {
                ctx.strokeStyle = getSegmentColor(segment.strength, segment.type);
            }

            if (segment.consumed && !isSelected && !isHovered) {
                ctx.strokeStyle = segment.type === 'bid'
                    ? 'rgba(38, 166, 154, 0.28)'
                    : 'rgba(239, 83, 80, 0.28)';
            }

            ctx.setLineDash(segment.consumed ? [6, 5] : []); 
            ctx.stroke();

            if (segment.consumed && endXRaw !== null) {
                ctx.save();
                ctx.shadowBlur = 0;
                ctx.fillStyle = segment.type === 'bid'
                    ? 'rgba(38, 166, 154, 0.82)'
                    : 'rgba(239, 83, 80, 0.82)';
                ctx.beginPath();
                ctx.arc(Math.min(DRAW_X2, Math.max(DRAW_X1, endXRaw)), y, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }

            // Optional: Very thin white center for selected level to add "crispness"
            if (isSelected) {
                ctx.save();
                ctx.shadowBlur = 0;
                ctx.lineWidth = 0.8;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
                ctx.stroke();
                ctx.restore();
            }
            
            // Reset shadow
            if (isSelected || isHovered) {
                ctx.shadowBlur = 0;
            }
            ctx.setLineDash([]);
            
            drawnCount++;
        });

        ctx.restore();
        // console.log(`Render Overlay: drawn=${drawnCount}, total=${segmentsRef.current.size}`);
    };

    return (
        <div
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoveredLevel(null)}
            style={{ position: 'relative', width: '100%', height: '100%' }}
        >
            <div ref={chartContainerRef} style={{ width: '100%', height: '100%' }} />
            <canvas 
                ref={canvasRef}
                style={{ 
                    position: 'absolute', 
                    top: 0, 
                    left: 0, 
                    width: '100%', 
                    height: '100%',
                    pointerEvents: 'none',
                    zIndex: 10 
                }}
            />
            {hoveredLiquidity && (
                <div
                    style={{
                        position: 'absolute',
                        left: `${Math.min(hoveredLiquidity.x + 14, Math.max(12, (chartContainerRef.current?.clientWidth || 0) - 220))}px`,
                        top: `${Math.max(12, Math.min(hoveredLiquidity.y + 14, (chartContainerRef.current?.clientHeight || 0) - 122))}px`,
                        zIndex: 20,
                        width: '190px',
                        padding: '10px 12px',
                        borderRadius: '6px',
                        border: `1px solid ${themeMode === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.14)'}`,
                        background: themeMode === 'dark' ? 'rgba(18, 18, 22, 0.96)' : 'rgba(255, 255, 255, 0.96)',
                        color: THEMES[themeMode].text,
                        boxShadow: themeMode === 'dark' ? '0 10px 30px rgba(0,0,0,0.45)' : '0 10px 24px rgba(0,0,0,0.18)',
                        fontFamily: 'sans-serif',
                        fontSize: '12px',
                        lineHeight: 1.45,
                        pointerEvents: 'none'
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', fontWeight: 700 }}>
                        <span>
                            {hoveredLiquidity.consumed
                                ? 'Collected liquidity'
                                : hoveredLiquidity.type === 'bid' ? 'Buy limit orders' : 'Sell limit orders'}
                        </span>
                        <span style={{ color: hoveredLiquidity.type === 'bid' ? '#26a69a' : '#ef5350' }}>
                            {Math.round(hoveredLiquidity.strength * 100)}%
                        </span>
                    </div>
                    <div style={{ marginBottom: '6px', color: hoveredLiquidity.type === 'bid' ? '#26a69a' : '#ef5350', fontWeight: 700 }}>
                        {hoveredLiquidity.type === 'bid' ? 'Buy side / bids' : 'Sell side / asks'}
                        {hoveredLiquidity.consumed ? ' - crossed by candle' : ''}
                    </div>
                    <div>Price: <strong>{hoveredLiquidity.price.toFixed(2)}</strong></div>
                    <div>Volume: <strong>{hoveredLiquidity.volume.toFixed(2)} BTC</strong></div>
                    <div>Liquidity: <strong>{formatLiquidity(hoveredLiquidity.notionalUsd)}</strong></div>
                </div>
            )}
        </div>
    );
};
