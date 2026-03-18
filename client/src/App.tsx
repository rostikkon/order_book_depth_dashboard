import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import useWebSocket, { ReadyState } from 'react-use-websocket';
import { Chart } from './Chart';
import { AggregatedBook, Candle, SelectedLevel, ThemeMode, Language, THEMES, TRANSLATIONS } from './types';

const WS_URL = 'ws://localhost:3001';

function App() {
    const [socketUrl] = useState(WS_URL);
    const { sendMessage, lastMessage, readyState } = useWebSocket(socketUrl, {
        shouldReconnect: (closeEvent) => true,
        reconnectAttempts: 10,
        reconnectInterval: 3000,
    });

    const [candles, setCandles] = useState<Candle[]>([]);
    const [depth, setDepth] = useState<AggregatedBook | null>(null);
    const [currentPrice, setCurrentPrice] = useState<number | null>(null);
    const [selectedPrice, setSelectedPrice] = useState<number | null>(null);
    
    // UI State
    const [themeMode, setThemeMode] = useState<ThemeMode>('dark');
    const [language, setLanguage] = useState<Language>('EN');

    // Config
    const [bucketSize, setBucketSize] = useState(100);
    const [rangeUsd, setRangeUsd] = useState(5000);
    const [minNotional, setMinNotional] = useState(3000000);

    const t = TRANSLATIONS[language];
    const colors = THEMES[themeMode];

    // Reset selected price when config changes
    useEffect(() => {
        setSelectedPrice(null);
    }, [bucketSize, rangeUsd, minNotional]);

    // Tooltip State
    const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
    const tooltipAnchorRef = useRef<HTMLSpanElement | null>(null);
    const [tooltipPos, setTooltipPos] = useState({ top: 0, left: 0 });

    // Close tooltip on click outside
    useEffect(() => {
        const handleClick = () => setActiveTooltip(null);
        window.addEventListener('click', handleClick);
        return () => window.removeEventListener('click', handleClick);
    }, []);

    const TooltipIcon = ({ id, text }: { id: string, text: string }) => {
        const iconRef = useRef<HTMLSpanElement>(null);

        return (
            <span 
                ref={iconRef}
                style={{ 
                    position: 'relative', 
                    display: 'inline-flex', 
                    alignItems: 'center', 
                    justifyContent: 'center',
                    width: '14px',
                    height: '14px',
                    borderRadius: '50%',
                    border: `1px solid ${colors.text}88`,
                    fontSize: '10px',
                    cursor: 'pointer',
                    marginLeft: '4px',
                    color: colors.text,
                    opacity: 0.7
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    if (activeTooltip === id) {
                        setActiveTooltip(null);
                    } else {
                        const rect = iconRef.current?.getBoundingClientRect();
                        if (rect) {
                            setTooltipPos({ 
                                top: rect.bottom + 8, 
                                left: rect.left + rect.width / 2 
                            });
                        }
                        setActiveTooltip(id);
                    }
                }}
            >
                ?
                {activeTooltip === id && createPortal(
                    <div style={{
                        position: 'fixed',
                        top: `${tooltipPos.top}px`,
                        left: `${tooltipPos.left}px`,
                        transform: 'translateX(-50%)',
                        width: '200px',
                        padding: '10px 14px',
                        backgroundColor: themeMode === 'dark' ? '#1e1e1e' : '#ffffff',
                        color: colors.text,
                        border: `1px solid ${colors.panelBorder}`,
                        borderRadius: '6px',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                        zIndex: 999999,
                        fontSize: '12.5px',
                        lineHeight: '1.5',
                        textAlign: 'left',
                        pointerEvents: 'none'
                    }}>
                        {text}
                    </div>,
                    document.body
                )}
            </span>
        );
    };

    // Derived: Find current data for selected level
    const activeSelectedLevel = useMemo(() => {
        if (!selectedPrice || !depth) return null;
        
        // Search in bids and asks for the closest price
        const level = [...depth.bids, ...depth.asks].find(l => Math.abs(l.price - selectedPrice) < 0.1);
        
        // Check if level exists AND passes current minNotional
        if (level && level.notionalUsd >= minNotional) {
            return {
                price: level.price,
                volume: level.volume,
                notionalUsd: level.notionalUsd
            } as SelectedLevel;
        }
        
        return null; // Level disappeared or no longer qualifies
    }, [depth, selectedPrice, minNotional]);

    // Handle incoming messages
    useEffect(() => {
        if (lastMessage !== null) {
            try {
                const msg = JSON.parse(lastMessage.data);
                
                if (msg.type === 'history') {
                    setCandles(msg.data);
                } else if (msg.type === 'price') {
                    setCurrentPrice(msg.data.price);
                    // Update current candle if needed (optional, simplified)
                } else if (msg.type === 'candle') {
                    const newCandle = msg.data;
                    setCandles(prev => {
                        const last = prev[prev.length - 1];
                        if (last && last.time === newCandle.time) {
                            // Update last candle
                            const updated = [...prev];
                            updated[updated.length - 1] = newCandle;
                            return updated;
                        } else {
                            // Add new candle
                            return [...prev, newCandle];
                        }
                    });
                } else if (msg.type === 'depth') {
                    // console.log(`Message type=depth bids=${msg.data.bids.length} asks=${msg.data.asks.length}`);
                    setDepth(msg.data);
                }
            } catch (e) {
                console.error(e);
            }
        }
    }, [lastMessage]);

    // Send config updates
    const updateConfig = useCallback((newBucket: number, newRange: number) => {
        setBucketSize(newBucket);
        setRangeUsd(newRange);
        sendMessage(JSON.stringify({
            type: 'config',
            bucketSize: newBucket,
            rangeUsd: newRange
        }));
    }, [sendMessage]);

    // Initial config send on connect
    useEffect(() => {
        if (readyState === ReadyState.OPEN) {
            updateConfig(bucketSize, rangeUsd);
        }
    }, [readyState, updateConfig]); // Careful with dependency loop

    const connectionStatus = {
        [ReadyState.CONNECTING]: t.connecting,
        [ReadyState.OPEN]: t.open,
        [ReadyState.CLOSING]: t.closing,
        [ReadyState.CLOSED]: t.closed,
        [ReadyState.UNINSTANTIATED]: t.uninstantiated,
    }[readyState];

    return (
        <div style={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: colors.background, color: colors.text }}>
            {/* Header / Controls */}
            <div style={{ 
                padding: '10px', 
                borderBottom: `1px solid ${colors.panelBorder}`, 
                display: 'flex', 
                gap: '20px', 
                alignItems: 'center',
                backgroundColor: colors.panelBg,
                color: colors.text,
                fontFamily: 'sans-serif'
            }}>
                <div style={{ fontWeight: 'bold' }}>{t.title}</div>
                
                <div style={{ display: 'flex', alignItems: 'center' }}>
                    <label style={{ marginRight: '5px', fontSize: '12px', color: '#888' }}>{t.bucketSize}:</label>
                    <select 
                        value={bucketSize} 
                        onChange={(e) => updateConfig(Number(e.target.value), rangeUsd)}
                        style={{ background: themeMode === 'dark' ? '#222' : '#fff', color: colors.text, border: `1px solid ${colors.panelBorder}`, padding: '2px 5px' }}
                    >
                        <option value="50">50 USD</option>
                        <option value="100">100 USD</option>
                        <option value="250">250 USD</option>
                        <option value="500">500 USD</option>
                    </select>
                    <TooltipIcon id="bucket" text={t.tooltipBucketSize} />
                </div>

                <div style={{ display: 'flex', alignItems: 'center' }}>
                    <label style={{ marginRight: '5px', fontSize: '12px', color: '#888' }}>{t.range}:</label>
                    <select 
                        value={rangeUsd} 
                        onChange={(e) => updateConfig(bucketSize, Number(e.target.value))}
                        style={{ background: themeMode === 'dark' ? '#222' : '#fff', color: colors.text, border: `1px solid ${colors.panelBorder}`, padding: '2px 5px' }}
                    >
                        <option value="3000">3000</option>
                        <option value="5000">5000</option>
                        <option value="10000">10000</option>
                    </select>
                    <TooltipIcon id="range" text={t.tooltipRange} />
                </div>

                <div style={{ display: 'flex', alignItems: 'center' }}>
                    <label style={{ marginRight: '5px', fontSize: '12px', color: '#888' }}>{t.minNotional}:</label>
                    <select 
                        value={minNotional} 
                        onChange={(e) => setMinNotional(Number(e.target.value))}
                        style={{ background: themeMode === 'dark' ? '#222' : '#fff', color: colors.text, border: `1px solid ${colors.panelBorder}`, padding: '2px 5px' }}
                    >
                        <option value="1000000">1M</option>
                        <option value="3000000">3M</option>
                        <option value="5000000">5M</option>
                        <option value="10000000">10M</option>
                    </select>
                    <TooltipIcon id="notional" text={t.tooltipMinNotional} />
                </div>

                {activeSelectedLevel && (
                    <div style={{ 
                        marginLeft: '20px', 
                        padding: '2px 10px', 
                        backgroundColor: themeMode === 'dark' ? 'rgba(120, 80, 255, 0.1)' : 'rgba(120, 80, 255, 0.05)', 
                        borderLeft: '3px solid #7850ff',
                        display: 'flex',
                        gap: '15px',
                        fontSize: '13px'
                    }}>
                        <span>{t.price}: <span style={{ color: colors.text, fontWeight: 'bold' }}>{activeSelectedLevel.price.toFixed(2)}</span></span>
                        <span>{t.volume}: <span style={{ color: colors.text, fontWeight: 'bold' }}>{activeSelectedLevel.volume.toFixed(2)} BTC</span></span>
                        <span>{t.notional}: <span style={{ color: colors.text, fontWeight: 'bold' }}>${(activeSelectedLevel.notionalUsd / 1000000).toFixed(2)}M</span></span>
                    </div>
                )}

                <div style={{ marginLeft: 'auto', display: 'flex', gap: '15px', alignItems: 'center' }}>
                    {/* Theme Switcher */}
                    <button 
                        onClick={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
                        style={{ 
                            background: 'none', 
                            border: 'none', 
                            cursor: 'pointer', 
                            fontSize: '18px',
                            padding: '4px',
                            display: 'flex',
                            alignItems: 'center',
                            borderRadius: '4px',
                            backgroundColor: themeMode === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)'
                        }}
                        title={themeMode === 'dark' ? 'Dark Mode' : 'Light Mode'}
                    >
                        {themeMode === 'dark' ? '🌙' : '☀️'}
                    </button>

                    {/* Language Switcher */}
                    <div style={{ display: 'flex', gap: '5px', backgroundColor: themeMode === 'dark' ? '#222' : '#eee', padding: '2px', borderRadius: '4px' }}>
                        {(['EN', 'CS'] as Language[]).map(lang => (
                            <button
                                key={lang}
                                onClick={() => setLanguage(lang)}
                                style={{
                                    padding: '2px 8px',
                                    fontSize: '11px',
                                    cursor: 'pointer',
                                    border: 'none',
                                    borderRadius: '3px',
                                    backgroundColor: language === lang ? '#7850ff' : 'transparent',
                                    color: language === lang ? '#fff' : colors.text,
                                    fontWeight: language === lang ? 'bold' : 'normal'
                                }}
                            >
                                {lang}
                            </button>
                        ))}
                    </div>

                    <div style={{ fontSize: '12px', color: '#888', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ color: readyState === ReadyState.OPEN ? '#4caf50' : '#f44336' }}>
                            ● {connectionStatus}
                        </span>
                        <span style={{ color: colors.text, fontWeight: 'bold' }}>
                            {currentPrice ? currentPrice.toFixed(2) : '---'}
                        </span>
                    </div>
                </div>
            </div>

            {/* Chart Area */}
            <div style={{ flex: 1, position: 'relative' }}>
                <Chart 
                    candles={candles} 
                    depth={depth} 
                    currentPrice={currentPrice} 
                    bucketSize={bucketSize}
                    rangeUsd={rangeUsd}
                    minNotional={minNotional}
                    selectedPrice={selectedPrice}
                    onPriceSelect={setSelectedPrice}
                    themeMode={themeMode}
                />
            </div>
        </div>
    );
}

export default App;
