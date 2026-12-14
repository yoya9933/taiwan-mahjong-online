<div align="center">

# 🀄 雀華 · 台灣十六張麻將
### Taiwan Mahjong Online

**瀏覽器即可暢玩的 2.5D 日系動漫風正統台灣 16 張麻將**  
支援單人 AI 對戰、Cloudflare Durable Objects 線上 6 碼開房連線、決定性牌譜回放與即時聽牌提示

<p>
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=0B1220" alt="React" />
  <img src="https://img.shields.io/badge/PixiJS-v8-E72264?style=for-the-badge&logo=pixijs&logoColor=white" alt="PixiJS v8" />
  <img src="https://img.shields.io/badge/Cloudflare_Workers-Durable_Objects-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/Vitest-3.0-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest" />
  <img src="https://img.shields.io/badge/Original_Art-100%25_原創日系美術-D9A74A?style=for-the-badge" alt="Original Art" />
</p>

<br />

<a href="https://taiwan-mahjong-online.sean8411.workers.dev/">
  <img src="docs/art-concepts/concept_table_25d.png" alt="雀華 · 2.5D 牌桌美術概念圖（非實機截圖）" width="90%" />
</a>

<br />

### 🌐 線上遊玩網址

[![立即線上遊玩](https://img.shields.io/badge/▶_立即線上遊玩_(Cloudflare_Workers)-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white)](https://taiwan-mahjong-online.sean8411.workers.dev/)

👉 **[https://taiwan-mahjong-online.sean8411.workers.dev/](https://taiwan-mahjong-online.sean8411.workers.dev/)**

<sub>部署於 Cloudflare Workers + Durable Objects，免安裝即可直接體驗<strong>單人 AI 對戰</strong>與<strong>線上 6 碼房號多人連線</strong>（支援真人與 AI 混打、開局動畫、立體音效與決定性牌譜回放）。</sub>

</div>

---

## ✨ 核心特色

- **🀄 台灣 16 張正統規則引擎**：純 TypeScript 零依賴核心引擎（前後端共用），完整實作 **144 張含花牌（春夏秋冬、梅蘭竹菊）**、自動補花、**連 N 拉 N** 莊家計台、**嚦咕嚦咕 8 台**、搶槓、槓上開花、海底撈月與資訊隔離視角（區分公開與座位私有資訊）。
- **🧠 三段式向聽＋進張 AI**：內建啟發式麻將 AI，結合 **向聽數（Shanten）計算**、**有效進張評估（Waits / Ukeire）** 與場況捨牌策略，並於玩家回合提供即時聽牌提示列（Tenpai Hint Bar）。
- **🎨 2.5D 日系動漫牌桌＋開局發牌理牌動畫＋立體音效**：以 **PixiJS v8** 繪製深邃透視牌桌、立體牌面光影、開局發牌與理牌過場、吃碰槓胡角色特寫演出、同種牌高亮提示，搭配 Web Audio 合成牌桌立體音效與鍵盤快捷操作（`←/→` 選牌、`Enter/Space` 出牌或過、`Esc` 取消、`M` 靜音）。
- **☁️ Cloudflare Durable Objects 線上 6 碼房號對戰**：透過 `LobbyDO` 與 `RoomDO` 建構單執行緒權威牌桌狀態機，提供 6 碼房號開房／加入、WebSocket 低延遲同步、斷線狀態回復，並支援真人與 AI 混打。
- **🎞️ 決定性牌譜回放與手機觸控優化**：完整記錄每局牌山種子與動作序列，支援單人與線上對局之逐步牌譜重播；前端介面針對桌面與行動裝置皆進行響應式版面與觸控點選優化。

---

## 🎭 原創角色一覽

全數角色立繪與視覺概念皆為本專案原創設計，對局中吃、碰、槓、自摸與放槍胡牌皆配有專屬角色台詞與特寫演出：

<table>
  <thead>
    <tr>
      <th align="center">林清禾<br /><sub>茶室策士</sub></th>
      <th align="center">陳宇軒<br /><sub>都會棋手</sub></th>
      <th align="center">蘇語晴<br /><sub>櫻華雀姬</sub></th>
      <th align="center">周明遠<br /><sub>翠林宗師</sub></th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center">
        <img src="public/assets/characters/char_01_lin_qinghe.webp" alt="林清禾 - 茶室策士" width="160" />
      </td>
      <td align="center">
        <img src="public/assets/characters/char_02_chen_yuxuan.webp" alt="陳宇軒 - 都會棋手" width="160" />
      </td>
      <td align="center">
        <img src="public/assets/characters/char_03_su_yuqing.webp" alt="蘇語晴 - 櫻華雀姬" width="160" />
      </td>
      <td align="center">
        <img src="public/assets/characters/char_04_zhou_mingyuan.webp" alt="周明遠 - 翠林宗師" width="160" />
      </td>
    </tr>
    <tr>
      <td align="center"><sub>「茶剛好回甘，這局也正好收尾。」</sub></td>
      <td align="center"><sub>「計算分毫不差——自摸！」</sub></td>
      <td align="center"><sub>「好運連連，自摸啦！」</sub></td>
      <td align="center"><sub>「水到渠成，自摸！」</sub></td>
    </tr>
  </tbody>
</table>

<details>
<summary>🎬 查看和牌演出視覺概念圖（點擊展開）</summary>
<p align="center">
  <img src="docs/art-concepts/concept_callout_hu.png" alt="胡牌特寫演出概念圖" width="82%" />
</p>
</details>

---

## 📁 專案結構

```text
taiwan-mahjong-online/
├── .github/workflows/
│   └── deploy-pages.yml          # GitHub Pages 自動建置與部署流程
├── docs/art-concepts/            # 原創 2.5D 牌桌、特寫演出與角色概念圖
├── public/assets/characters/     # 遊戲內 4 位原創角色立繪素材
├── migrations/
│   └── 0001_replays.sql          # 牌譜儲存結構（SQLite / D1）
├── src/
│   ├── engine/                   # 純 TypeScript 台灣 16 張核心規則引擎（零外部依賴）
│   │   ├── hand/                 #   面子拆解、向聽數（Shanten）、進張與聽牌判定
│   │   ├── rules/                #   台灣 16 張規則設定與預設集
│   │   ├── scoring/              #   台數計分系統（連 N 拉 N、嚦咕嚦咕 8 台、花牌等）
│   │   ├── actions.ts            #   合法動作型別定義
│   │   ├── claims.ts             #   吃／碰／槓／胡優先權仲裁
│   │   ├── reducer.ts            #   決定性純函式牌局狀態機
│   │   ├── tiles.ts & wall.ts    #   144 張牌定義與決定性洗牌牌山
│   │   └── view.ts               #   各家資訊隔離視角投影
│   ├── ai/                       # 三段式向聽＋進張啟發式 AI
│   ├── shared/                   # 前後端共用 WebSocket / API 協定型別
│   └── client/                   # React 19 + PixiJS v8 前端介面
│       ├── table/                #   2.5D 牌桌渲染、牌面繪製、發牌與高亮效果
│       ├── components/           #   大廳、等候室、行動列、聽牌提示、結算視窗、牌譜播放器
│       ├── audio/                #   Web Audio 合成音效引擎
│       ├── replay/               #   本機牌譜儲存與決定性重播
│       └── characters.ts         #   4 位原創角色資料與台詞設定
├── worker/                       # Cloudflare Workers + Durable Objects 後端
│   ├── index.ts                  #   API 路由與靜態資源入口
│   ├── LobbyDO.ts                #   6 碼房號配對與大廳管理
│   ├── RoomDO.ts                 #   單桌權威狀態機與 WebSocket 廣播
│   └── roomController.ts         #   房間控制器（含單元測試覆蓋）
├── tests/                        # Vitest 單元測試、嚦咕測試、牌譜回放與萬局隨機對局模擬
├── vite.config.ts                # Vite 建置設定
└── wrangler.jsonc                # Cloudflare Workers / Durable Objects 設定
```

---

## 🚀 快速開始

### 環境需求

- **Node.js** 22.19+
- **npm** 10+

### 安裝與啟動

```bash
# 1. 複製專案並安裝依賴
git clone https://github.com/yoya9933/taiwan-mahjong-online.git
cd taiwan-mahjong-online
npm install

# 2. 啟動前端開發伺服器（單人 AI 對戰、UI 與動畫開發）
npm run dev

# 3. 啟動本機 Cloudflare Workers + Durable Objects（完整線上 6 碼開房對戰）
npm run dev:cloudflare
```

啟動 `npm run dev:cloudflare` 後，瀏覽器開啟 `http://localhost:8787` 即可於本機同時測試多人線上開房與 AI 混打。

---

## 🧪 測試與驗證指令

本專案包含規則引擎單元測試、嚦咕嚦咕專項測試、AI 決策測試、決定性牌譜回放測試、`RoomController` 測試，以及大量隨機對局模擬（驗證規則狀態機不會死鎖或違反牌張守恆）：

```bash
npm run typecheck    # TypeScript 嚴格型別檢查（tsc --noEmit）
npm test             # 執行全套 Vitest 單元測試與隨機對局模擬（每步檢查牌張守恆）
npm run test:watch   # 開發期間持續監聽測試
npm run build        # 型別檢查並建置前端至 dist/client
```

---

## ☁️ 部署指南

### 1. Cloudflare Workers + Durable Objects（完整多人線上版）

`wrangler.jsonc` 已配置靜態資源託管（`dist/client`）與 `RoomDO` / `LobbyDO` SQLite Durable Objects 遷移：

```bash
# 登入 Cloudflare 帳號
npx wrangler login

# 建置前端並部署 Worker 與 Durable Objects
npm run deploy:cloudflare
```

部署完成後，Cloudflare 會配發 `https://taiwan-mahjong-online.<your-subdomain>.workers.dev`，即可與好友分享 6 碼房號線上開桌。

### 2. GitHub Pages（純前端單人 AI 試玩版）

專案內建 `.github/workflows/deploy-pages.yml`，每次推送至 `main` 分支時會先執行 TypeScript 型別檢查及 Vitest，通過後才以 `npx vite build --base=/taiwan-mahjong-online/` 建置並部署至 GitHub Pages，提供免後端即可遊玩的線上試玩體驗。


## 工程設計與驗證範圍

- [版本變更紀錄](CHANGELOG.md)（實際線上 Workers 版本以 `/api/health` 回傳為準）

- [線上對戰信任邊界、房間生命週期與規則驗證](docs/engineering.md)
- [AI 棋力評估與後續研究方向](docs/ai-evaluation.md)

首頁美術圖為設計概念，不是實機截圖；GitHub Pages 為單人試玩版，完整多人對戰需部署 Cloudflare Worker。

### 線上閒置與手機版面回歸

CI 使用本機 Wrangler 與真實 WebSocket 驗證等待室閒置 32 秒後開局、真人思考 12 秒後出牌，以及座位視角隔離；不以心跳掩蓋休眠問題。手機窄版採雙列手牌及獨立頂部資訊區，測試 320–1280px 的手牌幾何邊界；實機觸控仍須驗收。GitHub Pages 的多人入口導向 Workers 正式站。
