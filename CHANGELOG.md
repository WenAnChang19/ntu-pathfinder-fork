# NTU PathFinder — Fork 後改動紀錄（`30e862a` → `9e89957`）

- **基準版本**：`chenyinheng/ntu-pathfinder-fork`（`30e862a`）
- **目前版本**：`WenAnChang19/ntu-pathfinder-fork`（`9e89957`，`main` 分支）
- **線上部署**：https://ntu-pathfinder.onrender.com （Render Docker + PostgreSQL 18）
- **整體變動規模**：共 **3 個 commit**，異動 **23 個檔案**（`+2,187` / `-336` 行）

---

## 一、Commit 總覽

| Commit | 時間 | 主題 | 關鍵成果 |
| --- | --- | --- | --- |
| `faab8bc` | 2026-12-22 18:33 | 擴充課程與職涯資料庫 | 60 → **200 門課程**、5 → **20 條職涯路徑**，通過全數一致性檢查 |
| `d8095cd` | 2026-12-22 18:36 | 真實教師資料與收藏功能修正 | 移除「甲/乙/丙老師」改為臺大實際教師；修正取消收藏計數不變 Bug；首頁新增「我的收藏」 |
| `9e89957` | 2026-12-22 18:52 | 個人化排課預覽與行動版體驗升級 | 升級自動排課演算法、新增「學習設定 / 預覽排課」精靈、重構首頁探索與手機版垂直學習地圖 |

---

## 二、詳細改動內容

### 1. 擴充課程與職涯資料（`faab8bc`）
- **新增 140 門課程（合計 200 門）**：建立 `backend/app/seed_extra.py` 並匯入 `seed_data.py`，涵蓋電機、資工、資管、機械、材料、光電、醫工、數學、物理、統計、財金、經濟、工管、會計、設計、法律等跨領域課程，所有課號與 ID 全數唯一，且通過 `check_data.py`（無循環先修、階段順序符合先修、同階段零衝堂）。
- **新增 15 條職涯路徑（合計 20 條）**：
  - IC 設計 / 半導體 / 硬體：新增 **EDA 演算法**、**半導體元件與製程**、**韌體與嵌入式系統**
  - 通訊與光電：新增 **通訊與 5G/6G 系統**、**光電與雷射**
  - 軟體 / 資安 / 雲端 / 設計：新增 **資訊安全**、**雲端與 DevOps**、**前端與人機互動**、**遊戲與電腦圖學**
  - AI 與機器人：新增 **電腦視覺與機器人**、**NLP 與大型語言模型**
  - 資料 / 金融 / 商業 / 生醫：新增 **資料科學家**、**量化研究員與金融工程師**、**生醫工程與醫療影像**、**科技產品經理**
- **更新文案與測試**：同步更新 `Home.tsx`、`Courses.tsx`、`README.md`，以及 `test_ms3.py`（200 門課 / 20 條路徑）與 `test_ms4.py`（20 條路徑、190 組兩兩重疊度）。

### 2. 臺大實際教師與收藏功能修正（`d8095cd`）
- **移除「甲 / 乙 / 丙老師」示意名稱**：
  - 將 `SECTIONS` 中 9 門多班次課程（22 個流水號）改為臺大實際常見授課教師（如：劉邦鋒、張傑帆、孔令傑、林宗賢、林致廷、張子璿、朱樺、蔡雅如、齊震宇、陳信樹、陳奕君、金藝璘、蘇柏青、顏嗣鈞、林軒田、蔡欣穆、陳宏銘、楊奕軒、李宏毅、江介宏、吳安宇）。
  - 同步更新 `SEED_SECTION_REVIEWS` 評價文字，並在 `main.py` 啟動時自動遷移修正資料庫內既有的舊示意評論。
- **修正收藏數 `(1)` 取消後不會更新的 Bug**：
  - 後端 `POST /api/favorites` 改為一併回傳最新 `favorite_count`。
  - 前端 `api.ts` 與 `PathDetail.tsx` 即時同步更新按鈕上的收藏數字，取消後立即從 `★ 已收藏 (1)` 變回 `☆ 收藏`。
- **新增查看收藏路徑介面**：
  - 在 `Home.tsx` 加入 `★ 我的收藏（N）` 篩選按鈕，並在已收藏的路徑卡片右上角顯示 `★ 已收藏` 標籤。

### 3. 個人化排課預覽與行動版學習地圖升級（`9e89957`）
- **後端排課演算法升級（`backend/app/services.py`）**：
  - 重構 `suggest_schedule()`：將「建議年級」與「建議先修」改為軟性偏好，針對多組排課優先策略（依解鎖後續課程數、單學期開課優先等）嘗試排程並挑選最佳解，避免選修課佔走唯一時段或因建議年級而整年漏排，同時嚴格遵守所有硬性條件（硬性先修、衝堂、學分與負擔上限、開課學期）。
  - 改善未排入原因（`unscheduled`）的提示訊息，並妥善處理過時或不存在的課程 ID。
- **個人化學習設定與排課預覽（`Planning.tsx`、`planning.ts`、`planning.css`、`store.tsx`）**：
  - 新增「我的學習設定 / 設定自動排課」彈窗（`<dialog>`）：可設定起始與結束學期、所屬系所、單學期學分上限與勾選已修課程（依系所優先排序）。
  - 在套用排課前新增 **「預覽學期計畫」** 步驟，即時呼叫 `suggest` + `checkPlan` 顯示各學期預覽與檢查結果，確認後才寫入個人計畫。
  - 實作 `nextCourses()` 推薦下學期可修課程邏輯，整合進 `PathDetail.tsx` 與 `Planner.tsx`。
- **首頁探索與手機版學習地圖重構（`Home.tsx`、`Home.css`、`LearningMap.tsx`、`LearningMap.css`）**：
  - 首頁新增 SVG 路線視覺裝飾（`RouteArt`）、領域分群篩選 chips（支援與搜尋及「我的收藏」並用）、結果計數與「比較職涯的共同課程」快速入口。
  - `LearningMap.tsx` 新增**手機版垂直分層地圖（`vertical-map`）**，點選課程可聚焦顯示先修／後續關聯並淡化無關課程，亦支援展開／收合全寬模式。
- **新增前後端自動化測試**：
  - 後端新增 `backend/tests/test_schedule.py`（以 `unittest` 驗證全部 20 條路徑在不同年級與學分限制下的排課正確性、無遺漏、無衝堂、先修保留等 5 項測試）。
  - 前端新增 `frontend/tests/planning.test.mjs`（以 Node 內建 `node:test` 驗證 `planning.ts` 的預設學期、先修排除、衝堂與學分/負擔上限邏輯）。

---

## 三、異動檔案清單（23 個檔案）

| 類別 | 新增檔案 | 修改檔案 |
| --- | --- | --- |
| **後端** | `backend/app/seed_extra.py` | `backend/app/main.py`、`backend/app/seed_data.py`、`backend/app/services.py` |
| **前端** | `frontend/src/planning.ts`、`frontend/src/components/Planning.tsx`、`frontend/src/components/planning.css`、`frontend/src/components/LearningMap.css`、`frontend/src/pages/Home.css` | `frontend/src/App.tsx`、`frontend/src/main.tsx`、`frontend/src/api.ts`、`frontend/src/store.tsx`、`frontend/src/components/LearningMap.tsx`、`frontend/src/pages/Home.tsx`、`frontend/src/pages/PathDetail.tsx`、`frontend/src/pages/Planner.tsx`、`frontend/src/pages/Courses.tsx` |
| **測試** | `backend/tests/test_schedule.py`、`frontend/tests/planning.test.mjs` | `backend/tests/test_ms3.py`、`backend/tests/test_ms4.py` |
| **文件** | — | `README.md` |
