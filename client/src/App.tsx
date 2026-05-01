import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import useWebSocket, { ReadyState } from 'react-use-websocket';
import { Chart } from './Chart';
import { AggregatedBook, Candle, SelectedLevel, ThemeMode, Language, CandleInterval, THEMES, TRANSLATIONS } from './types';

const WS_URL = 'ws://localhost:3001';

function App() {
    const [socketUrl] = useState(WS_URL);
    const { sendMessage, lastMessage, readyState } = useWebSocket(socketUrl, {
        shouldReconnect: () => true,
        reconnectAttempts: 10,
        reconnectInterval: 3000,
    });

    const [candles, setCandles] = useState<Candle[]>([]);
    const [depth, setDepth] = useState<AggregatedBook | null>(null);
    const [currentPrice, setCurrentPrice] = useState<number | null>(null);
    const [selectedPrice, setSelectedPrice] = useState<number | null>(null);

    const [themeMode, setThemeMode] = useState<ThemeMode>('dark');
    const [language, setLanguage] = useState<Language>('EN');

    const [bucketSize, setBucketSize] = useState(100);
    const [rangeUsd, setRangeUsd] = useState(5000);
    const [minNotional, setMinNotional] = useState(3000000);
    const [candleInterval, setCandleInterval] = useState<CandleInterval>('5m');

    const t = TRANSLATIONS[language];
    const colors = THEMES[themeMode];

    useEffect(() => {
        setSelectedPrice(null);
    }, [bucketSize, rangeUsd, minNotional, candleInterval]);

    const [activeTooltip, setActiveTooltip] = useState<string | null>(null);
    const [tooltipPos, setTooltipPos] = useState({ top: 0, left: 0 });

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
                className="tooltip-icon"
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
                    <div
                        style={{
                            position: 'fixed',
                            top: `${tooltipPos.top}px`,
                            left: `${tooltipPos.left}px`,
                            transform: 'translateX(-50%)',
                            width: '220px',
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
                        }}
                    >
                        {text}
                    </div>,
                    document.body
                )}
            </span>
        );
    };

    const activeSelectedLevel = useMemo(() => {
        if (!selectedPrice || !depth) return null;

        const level = [...depth.bids, ...depth.asks].find(l => Math.abs(l.price - selectedPrice) < 0.1);

        if (level && level.notionalUsd >= minNotional) {
            return {
                price: level.price,
                volume: level.volume,
                notionalUsd: level.notionalUsd
            } as SelectedLevel;
        }

        return null;
    }, [depth, selectedPrice, minNotional]);

    useEffect(() => {
        if (lastMessage === null) return;

        try {
            const msg = JSON.parse(lastMessage.data);

            if (msg.type === 'history') {
                setCandles(msg.data);
            } else if (msg.type === 'price') {
                setCurrentPrice(msg.data.price);
            } else if (msg.type === 'candle') {
                const newCandle = msg.data;
                setCandles(prev => {
                    const last = prev[prev.length - 1];
                    if (last && last.time === newCandle.time) {
                        const updated = [...prev];
                        updated[updated.length - 1] = newCandle;
                        return updated;
                    }

                    return [...prev, newCandle];
                });
            } else if (msg.type === 'depth') {
                setDepth(msg.data);
            }
        } catch (e) {
            console.error(e);
        }
    }, [lastMessage]);

    const updateBookConfig = useCallback((newBucket: number, newRange: number) => {
        setBucketSize(newBucket);
        setRangeUsd(newRange);
        sendMessage(JSON.stringify({
            type: 'config',
            bucketSize: newBucket,
            rangeUsd: newRange
        }));
    }, [sendMessage]);

    const updateTimeframe = useCallback((newInterval: CandleInterval) => {
        setCandleInterval(newInterval);
        sendMessage(JSON.stringify({
            type: 'config',
            candleInterval: newInterval
        }));
    }, [sendMessage]);

    useEffect(() => {
        if (readyState === ReadyState.OPEN) {
            sendMessage(JSON.stringify({
                type: 'config',
                bucketSize,
                rangeUsd,
                candleInterval
            }));
        }
    }, [readyState, sendMessage]);

    const connectionStatus = {
        [ReadyState.CONNECTING]: t.connecting,
        [ReadyState.OPEN]: t.open,
        [ReadyState.CLOSING]: t.closing,
        [ReadyState.CLOSED]: t.closed,
        [ReadyState.UNINSTANTIATED]: t.uninstantiated,
    }[readyState];

    const bucketOptions = [
        { value: 10, label: '10' },
        { value: 25, label: '25' },
        { value: 50, label: '50' },
        { value: 100, label: '100' },
        { value: 250, label: '250' },
        { value: 500, label: '500' },
        { value: 1000, label: '1K' }
    ];

    const rangeOptions = [
        { value: 1000, label: '1K' },
        { value: 3000, label: '3K' },
        { value: 5000, label: '5K' },
        { value: 10000, label: '10K' },
        { value: 20000, label: '20K' },
        { value: 50000, label: '50K' }
    ];

    const notionalOptions = [
        { value: 250000, label: '250K' },
        { value: 500000, label: '500K' },
        { value: 1000000, label: '1M' },
        { value: 3000000, label: '3M' },
        { value: 5000000, label: '5M' },
        { value: 10000000, label: '10M' },
        { value: 25000000, label: '25M' },
        { value: 50000000, label: '50M' }
    ];

    const timeframeOptions: { value: CandleInterval; label: string }[] = [
        { value: '5m', label: '5m' },
        { value: '1h', label: '1h' },
        { value: '4h', label: '4h' },
        { value: '1d', label: '1D' }
    ];

    const SegmentButton = ({
        active,
        children,
        onClick
    }: {
        active: boolean;
        children: React.ReactNode;
        onClick: () => void;
    }) => (
        <button
            type="button"
            className={`segment-button${active ? ' active' : ''}`}
            onClick={onClick}
        >
            {children}
        </button>
    );

    const ControlGroup = ({
        label,
        tooltipId,
        tooltipText,
        children
    }: {
        label: string;
        tooltipId: string;
        tooltipText: string;
        children: React.ReactNode;
    }) => (
        <div className="control-group">
            <div className="control-label">
                <span>{label}</span>
                <TooltipIcon id={tooltipId} text={tooltipText} />
            </div>
            <div className="segmented-control">
                {children}
            </div>
        </div>
    );

    return (
        <div className={`app-shell ${themeMode}`} style={{ backgroundColor: colors.background, color: colors.text }}>
            <div className="topbar" style={{ borderBottom: `1px solid ${colors.panelBorder}`, backgroundColor: colors.panelBg, color: colors.text }}>
                <div className="brand-block">
                    <div className="brand-title">{t.title}</div>
                    <div className="brand-subtitle">BTC/USDT real-time order book</div>
                </div>

                <div className="controls-row">
                    <ControlGroup label={t.timeframe} tooltipId="timeframe" tooltipText={t.tooltipTimeframe}>
                        {timeframeOptions.map(option => (
                            <SegmentButton key={option.value} active={candleInterval === option.value} onClick={() => updateTimeframe(option.value)}>
                                {option.label}
                            </SegmentButton>
                        ))}
                    </ControlGroup>

                    <ControlGroup label={t.bucketSize} tooltipId="bucket" tooltipText={t.tooltipBucketSize}>
                        {bucketOptions.map(option => (
                            <SegmentButton key={option.value} active={bucketSize === option.value} onClick={() => updateBookConfig(option.value, rangeUsd)}>
                                {option.label}
                            </SegmentButton>
                        ))}
                    </ControlGroup>

                    <ControlGroup label={t.range} tooltipId="range" tooltipText={t.tooltipRange}>
                        {rangeOptions.map(option => (
                            <SegmentButton key={option.value} active={rangeUsd === option.value} onClick={() => updateBookConfig(bucketSize, option.value)}>
                                {option.label}
                            </SegmentButton>
                        ))}
                    </ControlGroup>

                    <ControlGroup label={t.minNotional} tooltipId="notional" tooltipText={t.tooltipMinNotional}>
                        {notionalOptions.map(option => (
                            <SegmentButton key={option.value} active={minNotional === option.value} onClick={() => setMinNotional(option.value)}>
                                {option.label}
                            </SegmentButton>
                        ))}
                    </ControlGroup>
                </div>

                {activeSelectedLevel && (
                    <div className="selected-level" style={{ backgroundColor: themeMode === 'dark' ? 'rgba(38, 166, 154, 0.10)' : 'rgba(38, 166, 154, 0.08)' }}>
                        <span>{t.price}: <strong>{activeSelectedLevel.price.toFixed(2)}</strong></span>
                        <span>{t.volume}: <strong>{activeSelectedLevel.volume.toFixed(2)} BTC</strong></span>
                        <span>{t.notional}: <strong>${(activeSelectedLevel.notionalUsd / 1000000).toFixed(2)}M</strong></span>
                    </div>
                )}

                <div className="right-tools">
                    <div className="liquidity-legend">
                        <span><i className="legend-line active-line" /> Active</span>
                        <span><i className="legend-line collected-line" /> Collected</span>
                    </div>

                    <div className="compact-segmented">
                        <SegmentButton active={themeMode === 'dark'} onClick={() => setThemeMode('dark')}>Dark</SegmentButton>
                        <SegmentButton active={themeMode === 'light'} onClick={() => setThemeMode('light')}>Light</SegmentButton>
                    </div>

                    <div className="compact-segmented">
                        {(['EN', 'CS'] as Language[]).map(lang => (
                            <SegmentButton key={lang} active={language === lang} onClick={() => setLanguage(lang)}>
                                {lang}
                            </SegmentButton>
                        ))}
                    </div>

                    <div className="market-status">
                        <span className={`status-pill ${readyState === ReadyState.OPEN ? 'online' : 'offline'}`}>
                            {connectionStatus}
                        </span>
                        <span className="current-price" style={{ color: colors.text }}>
                            {currentPrice ? currentPrice.toFixed(2) : '---'}
                        </span>
                    </div>
                </div>
            </div>

            <div className="chart-area">
                <Chart
                    key={candleInterval}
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
