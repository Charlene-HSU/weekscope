# Weekscope 開發指南

Weekscope 是面向大眾、持續營運的個人排程服務。功能優先順序以專案擁有者每週安排任務的需求為準：今天先做哪件事？哪些任務在期限前排不下？少一段可用時間會影響什麼？每位使用者登入後都有自己的私人週曆、設定和試算結果。以下是第一版的開發決策與驗收方式。

## 前端

- 參考 Personal Web 的前端組合：React 19、TypeScript（strict）、Vite、pnpm、TanStack Router 檔案式路由，以及透過 Vite 整合的 Tailwind CSS 4。前端放在 `frontend/`，提交 pnpm lockfile。
- 在 `src/routes/` 組裝頁面，在 `src/components/ui/` 封裝 Base UI 的對話框、頁籤等互動元件。沿用 `@/` 指向 `src/`、以 `cn()` 合併樣式（clsx 與 tailwind-merge）、以 lucide-react 提供圖示的做法。
- 週曆採用 FullCalendar 的週時間格，區分已忙碌、建議任務與模擬停用的時段。使用文字標記變更與缺口；鍵盤使用者也能透過起訖時間表單建立相同的模擬。
- 把條件輸入與結果畫面拆開。週曆選取、表單及未來的自然語言輸入，都產生相同的模擬請求；結果畫面只呈現後端回傳的排程與差異。

## 全站視覺與互動

Weekscope 沿用 Personal Web 的設計系統，適用於登入、週曆、任務、What-if、帳號設定，以及載入、空白、錯誤與找不到頁面的狀態。建立前端時，將參考版的主題、樣式合併設定與用到的共用元件納入 Weekscope，讓單獨 checkout 的專案即可建置。下列路徑皆以 `frontend/` 為根。設計基準為 Personal Web 的 `d5f55ab`。[設計規則](https://github.com/Charlene-HSU/Personal-Website/blob/d5f55ab487b377ba1b491747818a557100554a0f/AGENTS.md#design-tokens-mandatory) · [主題樣式表](https://github.com/Charlene-HSU/Personal-Website/blob/d5f55ab487b377ba1b491747818a557100554a0f/src/index.css) · [共用元件](https://github.com/Charlene-HSU/Personal-Website/tree/d5f55ab487b377ba1b491747818a557100554a0f/src/components)

| 元素 | Weekscope 使用規則 |
| --- | --- |
| 底色與層次 | 頁面用 `background`（#0A0A0A），面板用 `surface`（#141414），主文字用 `foreground`（#FAFAFA），次要文字用 `gray`（#A1A1A1）。用 1px `rule`（#2A2A2A）細線和留白分區，面板無陰影。 |
| 操作與狀態 | `green`（#8DF280）用於主要動作和成功狀態，`blue`（#6A74E3）用於連結和焦點，`yellow`（#FCBF30）用於警示，`red`（#FF625B）用於錯誤。以「截止前缺 2 小時」「同步失敗」等文字說明狀態。 |
| 字體與字階 | 內文及中文使用自託管 Noto Sans TC、Inter 和系統字型；拉丁導覽標籤、日期、時間與工時數字使用 JetBrains Mono。使用 400、700 兩種字重。頁名用 `text-display`（桌面 48px／手機 32px），內文用 `text-paragraph`（16px／15px）。使用者輸入的任務名稱要能透過系統字型顯示字集外的中文字。 |
| 導覽與版面 | 沿用固定於頂端的半透明膠囊導覽列（`bg-black/35`），目前頁使用綠色與 `aria-current="page"`，手機使用選單。頁面沿用 `SectionShell` 的 `px-6`、`pt-header` 和置中 `max-w-content`（60rem）內容欄。區段負責上下留白，欄內以統一的 `gap` 排列。 |
| 元件與間距 | 間距以 0.25rem 為基準。按鈕和輸入框沿用 `h-control` 與 `rounded-md`；相鄰面板的組合外角用 `xl`、相接內角用 `sm`。任務詳情可沿用 Personal Web 帶三點標題列的 `Terminal` 面板，標題直接寫任務名稱。 |

### 實作規則

- 在 `src/index.css` 的 Tailwind `@theme` 集中定義顏色、字型、字級、行高、圓角與尺寸，保留參考版對 Tailwind 預設值的重設。尺寸以 rem 定義，手機覆寫集中在寬度小於 48rem 的區段。元件使用具名 token 與間距刻度，避免寫入一次性的任意值。新增 token 時記錄用途，新增字級或具名間距時同步更新 `src/lib/utils.ts` 的 tailwind-merge 設定。
- 通用控制項使用 `src/components/ui/` 的 Base UI 封裝。按鈕沿用 `primary`、`outline`、`ghost`、`inverted` 樣式；導向其他頁面的操作使用連結配 `buttonVariants()`。圖示採 lucide-react，純圖示按鈕提供可讀名稱與 Tooltip，登入提供者使用正式品牌素材。
- 介面文案、狀態說明與輔助標籤集中在 `src/content/`；動態數字用具名參數填入完整句子。日期和時間依介面語言與使用者設定的時區格式化。頁面使用語意標籤、連續的標題層級與正確的 `lang`。

### 套用到排程介面

- **登入與設定**使用相同內容欄、標題層級及表單間距。Google 和 GitHub 登入入口等高、同等醒目；連線狀態與表單錯誤顯示在對應控制項旁。
- **週曆與任務**將 FullCalendar 的底色、格線、事件、今日與選取狀態映射到全站 token。換週、回到今天與建立模擬沿用共用控制項。在手機提供同一週的逐日清單，保留工時、期限與時段選取操作。
- **What-if** 在桌面將「原排程」與「模擬後」面板並排，在手機依序堆疊。每項變更列出日期、原時段、新時段或工時缺口，讓使用者僅閱讀文字也能比較。

**畫面驗收**涵蓋桌面與手機。用相同視窗寬度並列對照 Personal Web 與 Weekscope 的導覽列、內容左緣、標題字階、按鈕高度和焦點樣式；再以鍵盤完成週曆選時段、執行試算和關閉對話框。所有互動元素沿用 `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue`，文字與控制項對比符合 WCAG AA，開啟 `prefers-reduced-motion` 時停用裝飾性動態。

## 登入、身分綁定與私人工作區

登入頁提供「使用 Google 繼續」與「使用 GitHub 繼續」。兩個入口共用 Weekscope 帳號、session 與登出流程。後端依提供者執行各自的身分驗證。

| 登入方式 | 後端如何辨識使用者 | 要求的資料 |
| --- | --- | --- |
| Google OpenID Connect | 驗證 ID token 的簽章、簽發者、受眾、期限與 nonce，以受信任的 Google issuer 和 `sub` 識別身分。 | 使用登入所需的 OIDC scopes；行事曆與 Tasks 另行授權。[Google 登入文件](https://developers.google.com/identity/openid-connect/openid-connect) |
| GitHub OAuth App | 由後端完成 authorization code flow 與 PKCE (S256)，再用 access token 呼叫 `GET https://api.github.com/user`，取數字 `id` 作為穩定身分。 | 使用專供登入的 OAuth App，只取公開身分。即使使用者隱藏 email 或更改 GitHub 帳號名稱，仍可登入；完成身分查詢後即丟棄 access token。[GitHub OAuth 流程](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [GitHub 使用者 API](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) |

- 資料歸屬內部 `users.id`。以 `auth_identities(user_id, provider, subject)` 對應外部身分，`(provider, subject)` 設唯一限制。首次登入在同一筆交易建立帳號與身分，重複或並發回呼只會對應到一個帳號。即使兩家回傳相同 email，也只有使用者主動綁定才會共用帳號。
- 綁定第二種登入方式時，使用者從已登入的設定頁開始，重新驗證目前身分，再驗證要加入的身分。回呼綁定發起操作的 session、提供者與用途。若身分已屬其他帳號，保留兩邊原有歸屬；解除綁定時以交易確保至少保有一種登入方式。
- 登入、綁定與資料授權均由後端驗證短效、一次性的 `state`。以各環境設定的 origin 產生 redirect URI。開發與測試使用各自的 OAuth 應用設定；正式環境在提供者後台登記下列完整網址。

| 正式用途 | Callback URL |
| --- | --- |
| Google 登入或綁定登入身分 | `https://scope.wowkfccc.link/api/auth/google/callback` |
| GitHub 登入或綁定登入身分 | `https://scope.wowkfccc.link/api/auth/github/callback` |
| 連接 Google 行事曆與 Tasks | `https://scope.wowkfccc.link/api/connections/google/callback` |

- 完成登入後換發有期限、可撤銷的 Weekscope session，供所有 API Pod 共用。正式環境使用 HTTPS 及 `HttpOnly`、`Secure`、`SameSite=Lax` cookie，修改資料的請求需驗證 CSRF。登出時後端立即撤銷該 session。
- 私人 API 從 session 取得擁有者。查詢或修改任務、時段、資料連線與排程快照時，同時比對擁有者與資源 ID；模擬、快取、同步工作也要沿用該帳號範圍。
- 以任一方式登入後即可設定時區及可投入時段。點選「連接 Google 行事曆與 Tasks」才請求對應的唯讀權限，並把資料連線綁到當前 Weekscope 使用者。以 GitHub 登入的人也能完整使用這個流程；連接 Google 資料本身不會增加登入方式。略過或撤銷授權後仍可登入，設定頁顯示連線狀態與重連入口。[Google 網頁應用程式 OAuth 指南](https://developers.google.com/identity/protocols/oauth2/web-server)

## 後端、資料庫與同步

- `backend/` 採 Python、FastAPI、Pydantic 與 REST。以 Pydantic 定義輸入輸出並產生 OpenAPI 規格。排程函式接收普通資料，可獨立於 HTTP、資料庫和外部服務執行。
- 開發、整合測試與正式環境皆採 PostgreSQL。以 SQLAlchemy 定義資料關聯與交易，以 Alembic 版本化結構變更。用唯一限制避免重複建立登入身分、重複匯入同一來源任務；登入 session 和設定在服務重啟後仍可讀取。
- 每位使用者各自保存時區、可投入時段、剩餘工時和自訂期限。Google Tasks 以帳號、資料連線、清單 ID 與任務 ID 識別；在同一交易內更新匯入資料，並保留使用者填寫的估計。
- 公開服務預設使用各帳號自己的 Google OAuth 授權，呼叫 Calendar FreeBusy 與 Google Tasks 唯讀 API。只有在既有 MCP 支援逐一綁定使用者授權時，才用它作為該使用者的讀取來源。專案擁有者的私人 MCP 憑證只供本人使用。開卡與行事曆寫入仍由既有工具負責。
- 每次同步讀完所有分頁才標記成功。任一行事曆讀取失敗時，提示資料不完整，顯示上次成功同步時間，避免將失敗區間算成空閒。
- Google Tasks 的 `due` 是預定處理日期。保留其日期語意，讓使用者另外填寫真正的截止時間與剩餘工時。缺少期限時顯示「待確認期限」，缺少工時時顯示「待估」。
- Google refresh token 依使用者連線加密保存，金鑰與資料庫分開管理。解除連線時撤銷授權、清除憑證並停止同步；刪除帳號時一併清除其連線與私人資料。開發範例與測試使用虛構資料。

## K3s 部署與日常維運

正式服務網址為 `https://scope.wowkfccc.link`。Weekscope repo 負責程式、測試、Alembic migrations、容器建置與發布。正式環境的 manifests 由平台 repo 管理。映像 digest、資源需求與 PostgreSQL 供應商在上線前確認。[平台服務接入指南](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/docs/service-onboarding.md)

| 項目 | 實作約定 |
| --- | --- |
| 映像與執行 | 初版建議產生一個多階段 OCI 映像：建置 Vite，將靜態檔與 FastAPI 一起打包，由同一 HTTP 服務提供網站和 `/api`。SPA 的頁面重載回到前端入口，未知的 `/api/*` 保留 API 的 404。CI 通過檢查後發布至 GHCR，記錄來源 commit、節點相容架構與 digest；平台以 digest 部署。 |
| 平台登錄 | 在平台 repo 的 `apps/weekscope/` 維護 Kustomization、Namespace、Deployment、Service、Ingress 和服務說明；由 `applications/app-weekscope.yaml` 註冊。沿用既有 Application wave 1、Namespace wave -1、`selfHeal: true` 與 `prune: false`。Pod 使用非 root 身分，Service 的具名 HTTP port 與容器、探針一致。 |
| 公開入口 | 在平台的 `components/hostnames/` 加入 `weekscope: scope.wowkfccc.link` 與同名 Ingress 的 replacement，並在既有 Cloudflare Tunnel 登記 `scope.wowkfccc.link`。使用者經 HTTPS 抵達 Cloudflare，Tunnel 將流量送往 Traefik，再依 Host 路由到 Weekscope Service。[平台 hostname 約定](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/components/hostnames/README.md) |
| 設定與密鑰 | 公開 origin 與一般設定用 ConfigMap。資料庫連線、OAuth client secrets、Google token 加密金鑰等透過平台的 strict-scope Sealed Secrets 注入；文件只列 key 名稱。依平台慣例將密文綁定到最終 namespace 與 Secret 名稱。使用環境變數的 Pod 在密鑰輪替後滾動更新。[平台密鑰流程](https://github.com/Charlene-HSU/gitops-kubernetes-platform/blob/main/docs/secrets.md) |
| 資料與健康檢查 | 正式資料放在 Pod 生命週期之外的託管 PostgreSQL，本機開發可用 Docker Compose。提供 `/health/live` 檢查程序，`/health/ready` 檢查能否用資料庫服務請求。Google／GitHub 暫時故障時，在登入或同步流程呈現可重試狀態，維持既有 session 可用。 |

- 發版前在測試資料庫驗證從上一版升級。正式 migration 由使用同一映像的單一 Kubernetes Job 執行，在 Secret 就緒後啟動，成功才滾動更新 Deployment。結構變更需能與滾動更新期間的新舊版共存。回退應用時，以 Git revert 恢復前一個相容的 digest；資料庫復原另按已演練的程序處理。
- 啟用資料庫自動備份並保護解密所需金鑰。定期還原至隔離環境，確認登入身分、工作區設定與任務估計可讀取，記錄實際可恢復時間點與還原耗時。[PostgreSQL 備份與還原](https://www.postgresql.org/docs/current/backup.html)
- 上線檢查分兩處執行。Weekscope CI 驗證前後端、migration 與映像啟動；修改平台 manifests 時，在**平台 repo 根目錄**執行 `python3 scripts/validate.py`、`python3 -m unittest discover -s tests -v` 和 `python3 scripts/validate.py --render`。部署後從外網實測首頁、兩種登入回呼及同站 API，記錄驗證過的 revision 與 digest。
- 提供健康檢查，監測 API 錯誤率與同步失敗。記錄請求識別碼、結果與耗時，避免記錄憑證、任務內容及私人行程。公開註冊前，依實際申請的 Google scopes 確認正式同意畫面、隱私權政策與授權審查要求。[Google 公開應用程式授權審查](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)

## 排程與 What-if

1. 以指定的計算時間、使用者時區和週範圍建立快照。先取出使用者願意工作的時段，合併重疊忙碌區間後扣除，裁掉已過去的時間。以整數分鐘計算，區間包含起點、排除終點。
2. 對有估時與期限、可分段完成的任務，依期限先後安排到空檔；同期限以穩定的任務識別碼決定次序。每次分配後扣除已用時段，避免不同任務占用同一分鐘。
3. 逐項回傳已排時段與剩餘工時。期限落在規劃範圍內時，標明「截止前缺幾分鐘」；期限在週末之後時，只標示「本週尚餘工時」，避免提前判成延誤。
4. `POST /api/simulations` 接收基準快照識別碼與假設變更（例如停用某段時間），對同一份快照重跑排程。回傳移動的任務、原時段、新時段及缺口變化。試算期間基準排程與外部來源維持唯讀。

## 實作順序與驗收

| 順序 | 交付與驗收 |
| --- | --- |
| 1. 帳號與持久化 | 從空的 PostgreSQL 套用 migration。分別用 Google 和隱藏 email 的 GitHub 身分登入；各自的設定在重啟後仍可取回。同 email 不會自動合併；主動綁定可用任一方式回到原工作區。另驗證取消授權、重放回呼、身分已綁定與移除最後登入方式。私人 API 對訪客回 401，跨帳號讀寫及試算均拒絕。登出後舊 session 失效。 |
| 2. 排程核心 | 用虛構的一週資料與 pytest 驗證重疊行程、任務共用空檔、缺工時和跨週期限。固定快照重跑應得到相同結果。 |
| 3. 資料讀取與設定 | 以 GitHub 登入、連接 Google、選擇行事曆、補上工時及期限；下次用 GitHub 登入仍可取回。重複同步保留估計且沒有重複任務；解除 Google 資料連線後仍能用 GitHub 登入，另一位使用者也仍能同步。 |
| 4. 個人週視圖 | 看得到今天先做的任務、建議時段與截止前的缺口。在前端建立型別、ESLint、Prettier 檢查（`pnpm check`）、Vitest（`pnpm test`）與 Vite 建置（`pnpm build`）。 |
| 5. What-if | 設定一件週五截止的 5 小時任務，原本週三、四、五各排 2、2、1 小時。停用週四後，若週五截止前尚有 2 小時空檔，應顯示移動時段；若已滿，應顯示缺 2 小時。結束模擬可回到原排程。 |
| 6. 公開營運 | 在測試環境走完授權、同步、試算、登出及刪除帳號，演練一次備份還原與相容版本回退。正式 K3s rollout 後，從外網開啟 `https://scope.wowkfccc.link`，驗證兩種登入、資料隔離及 Pod 重建後的設定持久性。 |

後續加入本地或第三方語言模型時，讓模型把句子轉成既有的模擬請求，讓使用者確認後送出。推出小組協作時，另行定義成員同意分享的工時、進度及角色權限。任務相依、連續工時或跨人分配成為需求時，再評估 OR-Tools CP-SAT。
