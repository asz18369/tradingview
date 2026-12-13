# 🦝 PangDai Chart — 開源看盤軟體

一個類似 TradingView 體驗的開源看盤軟體，純前端、零相依套件（Vanilla JS + Canvas），
可以直接用 GitHub Pages 上線，或在本機用 localhost 開啟。

## 功能

- **即時 K 線**：加密貨幣（BTCUSDT、ETHUSDT…）走 Binance 公開 API + WebSocket 即時串流；
  台股／美股（2330、NVDA…）走 Stooq 延遲日線
- **週期**：1m / 5m / 15m / 1h / 4h / 1d / 1w（股票為日線／週線）
- **多圖版面**：1 / 2 / 4 圖同時看不同商品
- **技術指標**：MA、EMA（參數可調）、布林通道、VWAP、成交量、RSI、MACD、KD
- **畫線工具**：趨勢線、水平線、費波納契回撤、矩形、文字、測量（漲跌幅＋K 線根數）
- **自選清單**：即時價格與漲跌幅，點選切換圖表
- **訂單簿與逐筆成交**（加密貨幣，Binance 深度）
- **價格警報**：突破／跌破通知（頁面開啟時，支援瀏覽器 Notification）
- **K 線重播**：播放／單步／拖曳進度，適合練習判讀與教學
- **策略回測**：均線交叉、RSI 策略的報酬、最大回撤、勝率（未計手續費）
- **本機保存**：版面、自選、畫線、警報、指標設定存在 localStorage，重新整理不消失
- 紅漲綠跌／綠漲紅跌可切換；滑鼠滾輪縮放、拖曳平移、十字線 OHLC

## 快速開始

### 本機開啟

```bash
# 任一靜態伺服器皆可，例如 Python：
python3 -m http.server 8000
# 瀏覽器開啟 http://localhost:8000
```

> 直接用瀏覽器開 `index.html`（file://）多數功能也能運作，但建議用 localhost，
> 避免部分瀏覽器對跨來源請求的限制。

### 部署到 GitHub Pages

```bash
git init
git add .
git commit -m "feat: PangDai Chart 開源看盤軟體"
git branch -M main
git remote add origin https://github.com/<你的帳號>/<repo名稱>.git
git push -u origin main
```

然後到 GitHub repo 的 **Settings → Pages → Branch 選 main / (root)**，儲存後即可取得公開網址。

## 專案結構

```
trading-chart/
├── index.html            # 頁面骨架
├── assets/
│   ├── css/style.css     # 深色主題樣式
│   └── js/app.js         # 全部邏輯：資料層、指標、繪圖、畫線、警報、回測
├── README.md
└── LICENSE               # MIT
```

## 資料來源與限制

| 商品 | 來源 | 即時性 |
|---|---|---|
| 加密貨幣（*USDT） | Binance 公開 REST + WebSocket | 即時串流 |
| 美股（NVDA、AAPL…） | Stooq 日線 CSV | 延遲、日線 |
| 台股（2330、0050…） | Stooq 日線 CSV（.tw） | 延遲、日線 |

- 連不到行情來源時，圖表會顯示**明確標示的示範數據**，不會假裝是真實報價。
- 警報只在頁面開啟時觸發；若要伺服器端 24 小時監控，需要另外加後端。
- 台股／美股即時報價需串接券商或付費資料 API（例如 Fugle、Shioaji、Polygon），
  可在 `assets/js/app.js` 的 `fetchStock()` 換成自己的資料來源。

## 免責聲明

本專案僅供學習與研究使用，不構成投資建議。回測結果未計手續費與滑價，
過去績效不代表未來表現。

## License

[MIT](LICENSE)
