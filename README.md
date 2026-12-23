# GPX 運動講評

匯入 GPX、TCX 或 FIT，看軌跡圖、每公里配速、這次的表現講評，和下次可以進步的地方。跑步機的紀錄也可以。純靜態網頁，沒有伺服器，檔案只在瀏覽器裡分析，不會上傳。

**線上看：** https://nibuchoo.github.io/gpx-gui/

**English:** import a GPX, TCX or FIT file, treadmill runs included, and get your track, splits, a written review and targets for next time. Everything runs in your browser and nothing is uploaded. Open it in English at https://nibuchoo.github.io/gpx-gui/#en

![畫面](preview.png)

## 開啟 GitHub Pages

Settings → Pages → Source 選 **Deploy from a branch** → Branch 選 **main**、資料夾選 **/(root)** → Save。等一兩分鐘，上面的網址就會通。

也可以把整個資料夾抓下來，直接用瀏覽器打開 `index.html`。只有街道底圖會載不到（OpenStreetMap 要求網頁有網址），其他功能都一樣。

## 能做什麼

- **匯入**：按鈕選檔或直接拖進網頁，一次可以放很多個。支援 `.gpx`、`.tcx`、`.fit`，也可以是 `.gz` 或 `.zip`（Garmin 匯出的原始檔就是 ZIP，不用解開）。檔案裡有心率、步頻、功率的話會一起分析。
- **跑步機**：沒有 GPS 也能看。軌跡圖換成跑道圖，把距離繞在跑道上依快慢上色；配速旁邊附時速，下次的目標直接給 km/h。手錶記的距離和跑步機顯示的不一樣，可以自己填，配速會重算。
- **軌跡圖**：依快慢上色，可換街道圖、臺灣電子地圖、空照圖。
- **下載圖片**：樣式有「軌跡＋數據」「純軌跡」「純數據」，背景可選白底、黑底或透明。透明的有兩種配色，黑字配淺色的圖，白字配深色的圖，直接疊到照片上就能用。
- **距離與配速**：每 500 公尺、1 公里或 5 公里一段，可下載 CSV。
- **講評**：起步、前後半、配速起伏、心率漂移、步頻、上坡出力、停留，各自和參考範圍比。
- **下次**：最多三件要改的事，加上每公里的目標配速。目標可以自己調，建議和表格會跟著變。
- **和上次比**：匯入過的活動存在瀏覽器裡。下次匯入距離相近的活動，會列出差別，也會檢查上次說要改的有沒有做到。
- **中文和英文**：右上角切換，講評也會跟著換。第一次打開會跟著瀏覽器的語言；網址加 `#en` 或 `#zh` 可以指定。
- 跑步的分析最完整，會自動分辨間歇和跑走交替；騎車和健走登山用另外的規則。

想先試試看，可以匯入 `sample.gpx`。

## 講評怎麼算

規則都在 `js/review.js`，門檻可以直接改。

| 項目 | 算法 | 建議範圍 |
| --- | --- | --- |
| 起步 | 開頭約 10% 和中段（15–75%）的配速差 | 快不超過 3% |
| 前後半 | 後半比前半慢多少 | 2% 以內 |
| 配速起伏 | 切成小段，扣掉整體快慢趨勢後的變異 | ±4% 以內 |
| 心率漂移 | 前後半「速度 ÷ 心率」的差，略過前 5 分鐘 | 5% 以內 |
| 上坡出力 | 上坡換算成平路配速，和平路段比 | −10% 到 +4% |
| 停留 | 停留時間佔總時間的比例 | 3% 以內 |

- **停留**看前後幾秒的直線位移，不受 GPS 原地抖動影響。瞬間飄走的點會先丟掉；抖動太大的檔案，距離會先平滑再算。
- **坡度換算**用 Minetti 等人的跑步耗能公式。下坡只採計一半的省力效果，因為實際下坡的速度受腿的承受力限制；Strava 後來改用心率資料重做模型，也提到舊模型在下坡的預測有落差。換算比例再依這趟實際上坡慢多少調整；坡度和配速完全對不起來時就不換算，並在頁面上說明。
- **爬升**先平滑再累加，小於 2–8 公尺的起伏（依雜訊大小決定）不計。
- **距離**：TCX 和 FIT 用手錶記的距離，GPX 從軌跡算。沒有逐點距離的檔案（例如 Zepp 的跑步機紀錄），用速度乘時間補，再照檔案寫的總距離換算。檔案裡的自動分圈不採用，因為校正距離之後，分圈的時間會對不上。
- **暖身與收操**：開頭和最後用走的、皮帶剛啟動的部分，不拿來評配速，也不算進下次的目標。跑步機的坡度不換算。

參考資料：[Minetti 2002，坡度與跑步耗能](https://doi.org/10.1152/japplphysiol.01177.2001)、[Strava，坡度調整配速模型](https://medium.com/strava-engineering/an-improved-gap-model-8b07ae8886c3)、[Joe Friel，心率漂移](https://www.trainingpeaks.com/blog/aerobic-endurance-and-decoupling/)、[Heiderscheit 2011，步頻與關節負荷](https://pmc.ncbi.nlm.nih.gov/articles/PMC3022995/)。

這是依固定規則產生的建議，不是醫療意見。

## 流量與安全

- 全部是靜態檔案，沒有自己的伺服器、資料庫、帳號或金鑰。第一次打開約下載 230 KB；GitHub Pages 每月有 100 GB 的[軟性流量上限](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)。
- `index.html` 開頭的 Content-Security-Policy 只准載入本站的檔案，對外只能向兩個地圖網站要圖片，其他連線由瀏覽器擋下。要加別的底圖，記得把網址加進 `img-src`。
- 檔案裡的名稱都當成純文字顯示，裡面就算藏了程式碼也不會執行。
- GPX 的起點常常就是家門口，不要把自己的檔案放進公開的 repo。

## 檔案

| 檔案 | 內容 |
| --- | --- |
| `index.html`、`style.css` | 頁面與樣式 |
| `js/read.js` | 讀檔：GPX、TCX、FIT、壓縮檔，整理成同一種格式 |
| `js/engine.js` | 清理資料，算距離、配速、爬升、停留；語言用的 `tx('中文', 'English')` 也在這裡 |
| `js/review.js` | 講評規則與下次的目標 |
| `js/app.js` | 畫面、地圖、跑道圖、圖表、下載、紀錄 |
| `js/sample.js`、`sample.gpx` | 範例活動 |
| `vendor/`、`fonts/` | Leaflet 1.9.4、字型 |

沒有打包步驟。改過 `js/` 或 `style.css` 之後，把 `index.html` 裡的 `?v=` 數字加一再推上去，訪客才不會拿到瀏覽器留著的舊檔。要改文字，中英文都寫在同一個 `tx()` 裡；網頁上固定的字，英文放在 `data-en`。

要放到別的網站，上傳 `index.html`、`style.css`、`preview.png`、`js/`、`vendor/`、`fonts/` 就好，再把 `index.html` 的 `og:image` 換成那邊的網址。

## 資料來源與授權

- 地圖：© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors、[內政部國土測繪中心](https://maps.nlsc.gov.tw/)。OpenStreetMap 的圖磚是志工維運的，流量大的網站請改用其他圖磚服務。
- [Leaflet](https://leafletjs.com/)（BSD-2-Clause）、Barlow Condensed 與 Noto Sans CJK TC（SIL OFL 1.1），授權全文在各自的資料夾。
- 範例的路線取自 OpenStreetMap（ODbL），速度、心率、步頻是程式產生的，不是真人的紀錄。
