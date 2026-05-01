# Order Book Depth Dashboard

A real-time cryptocurrency dashboard for visualizing BTC/USDT price action and order book liquidity, with a focus on significant liquidity levels.

Video demonstration of project work: https://drive.google.com/file/d/1v-_09nPLD370F0j8iJ5p99zzJvINTUwC/view?usp=drive_link

---

## Features

### Real-time Candle Chart
- 5-minute BTC/USDT candles updated in real time

### Liquidity Visualization
- Horizontal liquidity levels displayed directly on the chart
- Levels are aggregated by configurable price step (**Bucket Size**)
- Only significant levels are shown using the **Min Notional** filter
- A single purple color gradient is used for liquidity levels
- Stronger levels are displayed with higher brightness, saturation, opacity, and line thickness

### Filtering and Configuration
- **Bucket Size** - groups nearby price levels into larger buckets
- **Range ($)** - limits the analysis to a price range around the current BTC price
- **Min Notional** - shows only levels whose total USD value is above the selected threshold

### Interactive Features
- Click on a liquidity level to select it
- Selected level information is displayed in the top bar:
  - Price
  - Volume
  - Notional
- Selected level is visually highlighted on the chart
- Selected level data updates automatically in real time
- Selected level is cleared when it no longer meets filter conditions

### UI Features
- Dark / Light theme switch
- English / Czech language switch
- Tooltips for all configuration settings
- Real-time current price line with dynamic color (green/red)

### Performance
- WebSocket connection for low-latency updates
- Local order book reconstruction from Binance depth stream
- Canvas overlay for efficient rendering of many liquidity levels

---

## Tech Stack

### Server
- Node.js
- Express
- WebSocket
- TypeScript

### Client
- React
- Vite
- TypeScript
- TradingView Lightweight Charts
- HTML5 Canvas

---

## Prerequisites

- Node.js (v16+ recommended)
- npm

Download Node.js:  
https://nodejs.org/en/download

---

## Installation

Install dependencies for the entire project:

```bash
npm run install:all

Or manually:

npm install
cd server
npm install
cd ../client
npm install
Running the Project

Run both server and client from the root:

npm run dev

Running with Docker

Build the image:

docker build -t order-book-depth-dashboard .

Start the app:

docker run --rm -p 5173:5173 -p 3001:3001 order-book-depth-dashboard

Then open:

http://localhost:5173

Run separately
Server (Port 3001)
cd server
npm start
Client (Port 5173)
cd client
npm run dev
Access the Application

Open in browser:

http://localhost:5173

Default Configuration

Bucket Size: 100 USD

Range ($): 5000

Min Notional: 3M

Theme: Dark

Language: English

How It Works
1. Order Book Data

The server connects to Binance WebSocket streams and receives real-time BTC/USDT order book updates.

2. Range Filtering

Only levels within the selected price range around the current price are processed.

3. Aggregation

Nearby price levels are grouped into buckets using the selected Bucket Size.

4. Liquidity Filtering

Only levels with sufficient volume (Min Notional) are displayed.

5. Visualization

The client renders:

candlestick chart

liquidity levels as horizontal segments

selected level info

current price line

Architecture

Server (/server)

Connects to Binance WebSocket (depth, trades, candles)

Maintains local order book

Filters levels by range

Aggregates levels into buckets

Calculates notionalUsd

Sends processed data to clients via WebSocket

Client (/client)

Renders candles using Lightweight Charts

Draws liquidity levels using Canvas overlay

Applies gradient styling based on liquidity strength

Handles UI interaction and level selection

Supports theme and language switching

Project Goal

The goal of this project is to visualize large liquidity levels in real time and help identify potential support and resistance zones created by significant limit orders.

Notes

Displays only visible order book liquidity

Does not include hidden or stop orders

Data depends on Binance API accuracy and latency
