# Taiwan Mahjong Online (台灣 16 張麻將線上對戰)

瀏覽器即可遊玩的日系動漫風 2.5D **台灣 16 張麻將**（支援單人對戰 AI 與多人開房連線）。

## 架構概覽

- **`src/engine/`**：純 TypeScript 台灣 16 張核心規則引擎（零 DOM / Workers 依賴，前後端共用）
- **`src/client/`**：React + PixiJS 前端介面（2.5D 牌桌、動畫與毛玻璃 HUD）
- **`worker/`**：Cloudflare Workers + Durable Objects（`LobbyDO` / `RoomDO` 單執行緒權威牌桌狀態機）
- **`docs/art-concepts/`**：原創日系動漫視覺概念圖

## 常用指令

```bash
npm install          # 安裝依賴
npm run typecheck    # TypeScript 型別檢查
npm test             # 執行引擎單元測試與萬局隨機對局模擬
npm run dev          # 啟動前端開發伺服器
npm run build        # 建置前端至 dist/client
npm run dev:cloudflare # 啟動本機 Cloudflare Worker + Durable Objects
```
