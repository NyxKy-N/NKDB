# NKDB · Changelog

GitHub Releases · UTC

## [v4.5.0](https://github.com/NyxKy-N/NKDB/releases/tag/v4.5.0) · 2026-12-26

- Explore ER neighborhoods, bookmark selections and present diagrams. Export a selection as transparent SVG or interactive offline HTML.
- Review model links and name changes, filter design issues and restore selected changes from history.
- Search saved local models, review sync status and manage linked devices.

## [v4.0.3](https://github.com/NyxKy-N/NKDB/releases/tag/v4.0.3) · 2026-12-22

### EN · Menus, motion and workspace controls

- Dropdowns, settings and floating panels now share a lighter glass finish. The layout menu groups actions and marks active modes.
- Switch tools, open a dialog or search with Ctrl+K with smoother transitions. Keyboard controls and touch pickers remain available.
- Review a deletion before confirming it. Open contextual hints from the inspector and adjust cookie preferences in About.
- Smoother About cards, feedback when dragging sliders and clearer menus on compact screens. Shared rooms keep motion off.

### 中文 · 菜单、动效与工作区操作优化

- 统一下拉菜单、设置和浮动面板的毛玻璃效果。布局菜单按用途分组，标出当前开启的选项。
- 优化工具切换、弹窗开合和 Ctrl+K 搜索动效，保留键盘导航和触屏原生选择器。
- 删除前可就地确认，在检查器按需查看提示，在「关于」中更改 Cookie 偏好。
- 优化关于页卡片、滑块数值反馈和窄屏菜单。协作房间内继续关闭动效。

### IT · Menu, animazioni e comandi dell’area di lavoro

- Menu, impostazioni e pannelli mobili hanno uno sfondo traslucido più leggero. Il menu del layout raggruppa i comandi e indica le modalità attive.
- Transizioni più fluide tra strumenti, finestre e ricerca con Ctrl+K. Restano disponibili la tastiera e i selettori nativi sui dispositivi touch.
- Conferma le eliminazioni accanto al comando, consulta i suggerimenti nel pannello delle proprietà e cambia le preferenze dei cookie in Informazioni.
- Migliorate le schede di Informazioni, la lettura dei valori dei cursori e i menu su schermi piccoli. Le animazioni restano disattivate nelle stanze condivise.

## [v4.0.2](https://github.com/NyxKy-N/NKDB/releases/tag/v4.0.2) · 2026-12-21

### EN · Workspace sync and continuous cardinality editing

- Change both ends of a cardinality range without reopening the menu. Each change can be undone separately.
- Sync multiple projects in a workspace, verify transfers between providers and recover local drafts.
- Import an ER diagram without leaving a collaboration room. Desktop apps notify you when an update is available.
- Larger sidebar controls, consistent spacing and corners, and staggered high-resolution image loading improve small screens and scrolling.

### 中文 · 工作区同步与连续编辑基数

- 在同一个菜单里连续调整基数上下限，每次更改都可单独撤销。
- 支持工作区多项目同步、跨云传输校验和本地草稿恢复。
- 协作中导入 ER 图可保持连接。桌面版可提示可用更新。
- 增大侧栏按钮，统一控件间距和圆角，高分辨率图片分批加载，减少滚动干扰。

### IT · Sincronizzazione e modifica delle cardinalità

- Modifica minimo e massimo senza riaprire il menu. Puoi annullare ogni modifica separatamente.
- Sincronizza più progetti nello stesso spazio, verifica i trasferimenti tra servizi e recupera le bozze locali.
- Importa uno schema ER senza uscire dalla sessione condivisa. Le app desktop segnalano gli aggiornamenti disponibili.
- Pulsanti laterali più grandi, spaziature e angoli uniformi e caricamento graduale delle immagini ad alta risoluzione.

## [v4.0.1](https://github.com/NyxKy-N/NKDB/releases/tag/v4.0.1) · 2026-12-21

### EN · Workspace controls and downloads

- Export opens a compact menu without moving the project toolbar. Language and menu controls share one capsule.
- Platform links open outside the homepage frame. Windows offers both Standard and Exam installers.
- The first workspace tour follows each control. Sharper posters, reversible lens effects and consistent materials improve the interface.
- Sidebar resizing keeps connectors visible. Updated macOS guides cover installation, recovery and backups.

### ZH · 工作区控件和下载修复

- 导出菜单展开时不再挤动项目工具栏。语言与菜单按钮恢复为一体式胶囊。
- 下载入口在首页框架外打开。Windows 可选择标准版或考试版。
- 首次工作区教学连续跟随控件。首页海报更清晰，折射随滚动双向变化，悬浮面板材质统一。
- 拖动侧栏时保留连线。新版 macOS 手册补充安装、恢复与备份说明。

### IT · Comandi e download

- Il menu Esporta si apre senza spostare la barra dei progetti. Lingue e menu tornano nello stesso gruppo.
- I download si aprono fuori dalla pagina iniziale. Per Windows puoi scegliere la versione standard o la versione per gli esami.
- La guida iniziale segue i comandi. Immagini più nitide, rifrazione reversibile e pannelli uniformi.
- I collegamenti restano visibili durante il ridimensionamento dei pannelli laterali. Guide macOS aggiornate con installazione, ripristino e backup.

## [v4.0.0](https://github.com/NyxKy-N/NKDB/releases/tag/v4.0.0) · 2026-12-21

### EN · Upgrading from NKDB 3.x

#### Upgrading your projects

- 4.0 still reads deepDB/2 projects. Export a backup from Projects before switching devices or removing 3.x. Open a copy in 4.0 and check all four tools, saved versions and any attached database.
- On the web, reopen NKDB in the same browser profile at the same address. Changing protocol, domain or port gives the site a different storage area. Use an exported backup to move your work.
- On desktop, close the old app before the first launch. If the reader finds a locked profile, close all older instances and retry. Keep the original data until you have verified the import.

#### How the workspace was rebuilt

- Much of the JavaScript that managed editor screens has moved to TypeScript. The four controllers share definitions for commands, data and events. Type checks now catch mismatched arguments during the build.
- Vue 3 now renders project cards, tool views, inspectors and menus. KeepAlive retains mounted views when you switch tools, reducing repeated setup and helping preserve your place.
- Vite builds the web bundles. The homepage runs separately from the editor runtime, and the router loads tool code on demand. Existing JavaScript still handles parts of the application.

#### Desktop · Tauri 2 and Rust

- The main window has moved from Electron to Tauri 2. Windows uses WebView2 and macOS uses the system WebKit view. A separate Electron reader helps recover older profiles during migration.
- Rust manages local files and writes the workspace to SQLite. Related changes are committed together. An outdated window cannot silently replace a newer revision in the same transaction.
- Standard and Exam maintain separate app identities and storage. Each looks for its own older NKDB or deepDB profiles. If two workspaces conflict, the importer assigns separate names and identifiers.
- After a successful import, the reader skips repeat imports. Transfer later 3.x edits manually and reconnect external storage in your new profile.

#### Saving, undo and recovery

- Rapid edits are grouped into draft writes. Desktop checkpoints wait for the corresponding SQLite commit. If saving fails, export the open project before closing the window.
- Large editor undo histories reuse unchanged parts of earlier snapshots, including nested attributes. The live model stays separate so later edits cannot change an older undo step.
- Desktop local backups open as separate copies. The latest project snapshot omits version history. For a full backup, close NKDB and preserve the entire app data folder. Local snapshots and SQLite files are unencrypted.

#### Drawing large diagrams

- Canvas draws visible entities, relationships and attribute markers. A spatial index narrows down which shapes to paint and which object is under the pointer. Moving a node reuses the list of connected edges.
- Where supported, Web Workers draw connections on OffscreenCanvas and WebGL 2 batches compatible shapes on the GPU. SVG and native controls remain available for export, keyboard input and fallback rendering.
- On dense diagrams, zooming below 40% can temporarily hide tiny labels. They return when zooming stops. Late frames from an older model are discarded to prevent connections from jumping back.

#### designER · Layout and review

- Preview six layouts before applying them. Choose Smart, Hierarchy, Horizontal, Vertical, Compact or Radial. Adjust spacing or limit the change to your selection.
- Move entities, labels and cardinalities separately. Cancelling a drag restores its starting position. A shared geometric model keeps ISA connections aligned between the canvas and vector export.
- Standard includes checks for SQL names, repeated relationships and key types. The impact view flags possible matches by name in other editors for manual review. A matching name alone never triggers a rewrite.

#### translatER · Tables and keys

- The relational editor now has its own local undo and redo history. Rename tables, edit columns and revisit a change without reloading the source diagram.
- Press Enter to confirm a table name. In the field input, Enter or a comma completes an entry. Key menus keep primary keys, foreign keys and grouped references together.

#### noER · Document collections

- The rebuilt inspector keeps nested fields, array item types, references, required and unique constraints together. Field actions carry the collection and field IDs so the correct branch is edited.
- Press L to switch reference mode. Ctrl or Command with L remains available to the browser. Use Ctrl or Command with Shift and Z to redo a change.

#### designQT · Query trees

- The new controller retains all eleven operators, including joins, grouping and division. Canvas draws ordinary operator cards and connections while editable controls handle expressions.
- Use L to lay out and centre the tree. Ctrl or Command with Shift and Z now also redoes an edit. Saved JSON trees can still be reopened.

#### P2P · Editing together

- All four tools share one session. Your teammates can work in different editors while each person controls their own zoom, pan and current selection.
- Yjs tracks changes to individual fields and text. For example, when one person renames an entity while another moves it, both changes can be merged. Room undo applies to your own edits.
- On large models, supported sessions can send a preview and individual regions first. Ready parts can accept attribute and relationship edits while the rest arrives. Incomplete or stale parts stay protected.

#### Connections and synchronisation

- Missing chunks are requested by transfer ID. When the host changes, pending requests move to the new host. Older clients can fall back to a compatible transfer mode.
- Before replacing a synced model, NKDB checks for duplicate IDs, broken references and cycles in ISA hierarchies. Keep a local export before resolving conflicts or leaving a room.
- A P2P link alone does not store a project permanently. WebRTC connectivity still depends on network policies and relay availability. Save a copy before the last person disconnects.

#### Homepage and motion

- The homepage uses GSAP and Lenis for scrolling, card transitions and refraction. Continue scrolling at the bottom to enter Projects. The moving P2P cursors on the homepage are a demonstration.
- Anime.js helps coordinate workspace transitions, menus, panels and notifications. Automatic motion adapts to slow frames and reduced motion preferences. P2P sessions suspend decorative workspace animations.
- English, Italian and Simplified Chinese share the same controls. Keyboard focus, hover feedback and menu positioning have been revised for both small screens and large displays.

#### Performance in context

- In a local Windows Chrome comparison with 3.0.9, a 100-entity chain opened in about 206 ms instead of 311 ms. For 2,500 entities the figures were 0.93 and 6.19 seconds. Each figure is the median of two runs on the same PC.
- Dense diagrams take longer. On a separate 4.0 grid test, 95th-percentile load times were 4.14 seconds for 2,500 entities and 6.83 seconds for 5,000. Hardware, connectivity and graph structure affect results.
- Some actions can still pause briefly, especially the first graphics load and restoring details after a large drag. Opening designQT took longer in some comparisons. Local collaboration tests cannot predict performance across different networks.

### 中文 · 从 NKDB 3.x 升级

#### 升级前，请先保留一份副本

- 4.0 继续读取 deepDB/2 项目。更换设备或卸载 3.x 前，请先在「项目」中导出备份。在 4.0 打开副本，核对四个工具的内容、历史版本和附带数据库。
- 网页版请使用原来的浏览器配置和网址。更换协议、域名或端口后，浏览器会使用另一块存储空间。请用导出的备份迁移项目。
- 桌面版首次启动前请关闭旧版程序。如果提示旧资料被占用，请退出所有旧版实例后重试。确认导入完整前，请保留旧数据。

#### 工作区重构用了哪些技术

- 原来管理编辑界面的许多 JavaScript 代码已迁移到 TypeScript。四个控制器共享命令、数据和事件定义，构建时就能发现参数类型不匹配等问题。
- 项目卡片、工具视图、属性面板和菜单改由 Vue 3 渲染。切换工具时，KeepAlive 会保留已挂载的视图，减少重复初始化，也更容易回到刚才的位置。
- Vite 负责打包网页资源。首页与编辑器运行环境分离，路由按需加载工具代码。部分应用逻辑继续使用原有 JavaScript。

#### 桌面端 · Tauri 2 与 Rust

- 主窗口从 Electron 迁移到 Tauri 2。Windows 使用 WebView2，macOS 使用系统 WebKit 视图。迁移旧资料时仍会用到独立的 Electron 读取器。
- Rust 负责本地文件读写，工作区以 SQLite 为主存储。相关变更在同一事务中提交。写入前会校验版本，防止旧窗口静默覆盖新数据。
- 标准版与考试版拥有独立的应用标识和数据目录，各自查找对应的旧 NKDB 或 deepDB 资料。工作区冲突时，导入器会分配不同名称和标识，保留两份内容。
- 导入成功后不会重复迁移。此后若继续在 3.x 编辑，请手动导入更新，并在新配置中重新连接外部存储。

#### 保存、撤销与恢复

- 连续输入会合并写入草稿。桌面版会等待对应的 SQLite 事务提交，再确认保存点。如果保存失败，请在关闭窗口前导出当前项目。
- 大型模型的撤销历史会复用相邻快照中未变的部分，包括嵌套属性。正在编辑的模型与历史快照隔离，后续操作不会改写旧的撤销步骤。
- 桌面本地备份会作为独立副本打开。每个项目的最新快照不包含版本历史。完整备份时请先关闭 NKDB，再保留整个应用数据目录。本地快照和 SQLite 文件未加密。

#### 大图渲染引擎

- Canvas 绘制视口内的实体、关系和属性标记。空间索引缩小绘制和鼠标命中的搜索范围。移动节点时复用相邻连线列表，减少全图遍历。
- 浏览器支持时，Web Worker 会在 OffscreenCanvas 中后台绘制连线，WebGL 2 将适合的图形交给 GPU 批量渲染。SVG 和原生控件继续承担导出、键盘输入和兼容渲染。
- 密集图缩放到 40% 以下时，过小的标签可能暂时隐藏，停止缩放后恢复。来自旧模型的迟到画面会被丢弃，减少连线突然跳回原位的现象。

#### designER · 排版与模型审查

- 自动排版支持预览智能、层级、横向、纵向、紧凑和放射六种方案。可以调整间距，也可以只对当前选区应用。
- 实体、标签和基数可分别移动。取消拖动时恢复起始位置。ISA 连线在画布与矢量导出中使用同一套几何计算。
- 标准版可检查 SQL 标识符、重复关系和键类型。影响分析会按名称列出其他工具中可能相关的对象，供手动核对。仅凭同名不会自动改写其他工具的内容。

#### translatER · 关系表与键

- 关系表编辑器现在有独立的本地撤销与重做历史。重命名表、调整字段后，可以直接回退，无需重新载入源 ER 图。
- 按回车确认表名。在字段输入框中，回车或逗号可完成一项输入。字段菜单集中管理主键、外键和组合引用。

#### noER · 文档集合

- 重构后的属性面板集中管理嵌套字段、数组元素类型、引用、必填和唯一约束。操作同时携带集合与字段标识，定位到正确的层级。
- 按 L 切换引用模式，Ctrl 或 ⌘ 加 L 仍可使用浏览器地址栏。按 Ctrl 或 ⌘ 加 Shift 和 Z 可重做。

#### designQT · 查询树

- 新控制器保留全部 11 种算子，包括连接、分组和除法。Canvas 绘制常规算子卡片与连线，表达式仍能通过编辑控件输入。
- 按 L 可重新排版并居中查询树。现在也支持 Ctrl 或 ⌘ 加 Shift 和 Z 重做。已保存的 JSON 查询树仍可打开。

#### P2P · 多人编辑

- 四个工具共用一个协作会话。成员可以分别在不同编辑器中工作，各自控制缩放、平移和当前选区。
- Yjs 跟踪字段与文本的增量变化。例如，一人修改实体名称，另一人同时移动实体，两项修改可以合并。房间内的撤销针对自己的编辑。
- 大图协作可优先传输预览与局部数据。在支持此方式的会话中，已就绪的区域可以提前编辑属性和关系，尚未完整载入或已过期的数据仍受保护。

#### 连接、重传与同步保护

- 缺失的分片按传输编号分别请求。房主更换后，待处理请求会转交新房主。旧客户端可以回退到兼容传输模式。
- 替换同步模型前，NKDB 会检查重复标识、失效引用和 ISA 继承环。处理冲突或退出房间前，建议保留一份本地导出文件。
- P2P 分享链接本身不会永久保存项目。WebRTC 连接仍受网络策略与中继可用性影响。最后一人断开前请保存副本。

#### 首页与工作区动效

- 首页使用 GSAP 和 Lenis 控制滚动、卡片聚合展开和折射效果。在页尾继续向下滚动即可进入「项目」。首页移动的协作光标仅用于演示。
- Anime.js 协调工作区转场、菜单、侧栏和通知动效。自动模式会根据慢帧和系统减少动态效果偏好调整。P2P 会话期间暂停工作区装饰动画。
- 英语、意大利语和简体中文共用同一套控件。键盘焦点、悬停反馈和菜单定位针对小屏与大屏进行了调整。

#### 实测速度与使用边界

- 在同一台 Windows 电脑的 Chrome 中，两轮测试的中位数显示，100 实体链式图的打开时间从 3.0.9 的 311 毫秒缩短至约 206 毫秒，2500 实体从 6.19 秒缩短至约 0.93 秒。
- 密集图需要更多时间。在另一组 4.0 网格图测试中，2500 和 5000 实体的加载时间 P95 分别为 4.14 秒和 6.83 秒。设备性能、连接条件和图结构都会影响实际体验。
- 首次初始化图形和大图拖动结束后恢复细节仍可能短暂停顿。部分测试中，designQT 切换耗时有所增加。本机协作测试也无法代表不同网络间的实际表现。

### IT · Aggiornamento da NKDB 3.x

#### Prima di aggiornare

- 4.0 legge ancora i progetti deepDB/2. Prima di cambiare dispositivo o disinstallare la 3.x, esporta una copia da Progetti. Aprila nella 4.0 e controlla i quattro strumenti, le versioni salvate e l’eventuale database allegato.
- Sul web riapri NKDB con lo stesso profilo del browser e allo stesso indirizzo. Cambiando protocollo, dominio o porta, il browser usa un archivio diverso. Per trasferire i progetti usa la copia esportata.
- Sul computer chiudi l’app precedente prima del primo avvio. Se il profilo risulta in uso, chiudi tutte le istanze precedenti e riprova. Conserva i dati originali finché non hai verificato l’importazione.

#### Come è cambiata l’area di lavoro

- Gran parte del codice JavaScript che gestiva gli editor è passata a TypeScript. I quattro controller condividono le definizioni di comandi, dati ed eventi. La compilazione rileva anche gli argomenti di tipo errato.
- Vue 3 gestisce le schede dei progetti, le viste degli strumenti, i pannelli delle proprietà e i menu. KeepAlive conserva le viste già aperte e riduce il lavoro necessario per tornare allo strumento precedente.
- Vite prepara i pacchetti web. La pagina iniziale è separata dagli editor e il router carica il codice degli strumenti quando serve. Alcune parti dell’applicazione continuano a usare JavaScript.

#### Desktop · Tauri 2 e Rust

- La finestra principale passa da Electron a Tauri 2. Windows usa WebView2 e macOS la vista WebKit di sistema. Un lettore Electron separato recupera i dati dei profili precedenti durante la migrazione.
- Rust gestisce i file locali e salva l’area di lavoro in SQLite. Le modifiche correlate vengono confermate insieme. Il controllo della revisione impedisce a una finestra rimasta indietro di sovrascrivere dati più recenti senza avviso.
- Standard ed Exam hanno identificativi e archivi separati. Ciascuna cerca i propri profili NKDB o deepDB precedenti. In caso di conflitto, le aree di lavoro vengono conservate con nomi e identificativi distinti.
- Dopo un’importazione riuscita, il lettore evita di ripeterla. Trasferisci manualmente le modifiche successive della 3.x e riconnetti gli archivi esterni nel nuovo profilo.

#### Salvataggio, annullamento e ripristino

- Le modifiche ravvicinate vengono raggruppate nella bozza. Sul desktop i punti di ripristino attendono la conferma di SQLite. Se il salvataggio fallisce, esporta il progetto aperto prima di chiudere la finestra.
- La cronologia di annullamento dei modelli grandi riutilizza le parti invariate, inclusi gli attributi annidati. Il modello in modifica resta separato dalle copie salvate, così i cambiamenti successivi non alterano i passaggi precedenti.
- Sul desktop i backup locali si aprono come copie separate. L’ultima copia del progetto non include la cronologia. Per un backup completo chiudi NKDB e conserva l’intera cartella dei dati. Le copie locali e i file SQLite non sono cifrati.

#### Disegno dei diagrammi grandi

- Canvas disegna le entità, le associazioni e gli attributi visibili. Un indice spaziale restringe la ricerca degli elementi da disegnare o selezionare. Spostando un nodo si riutilizza l’elenco dei collegamenti adiacenti.
- Dove disponibili, i Web Worker tracciano i collegamenti su OffscreenCanvas e WebGL 2 raggruppa le forme compatibili per la GPU. SVG e controlli nativi restano disponibili per esportazione, tastiera e disegno alternativo.
- Nei diagrammi densi, sotto il 40% di zoom le etichette più piccole possono sparire durante il movimento. Tornano quando lo zoom si ferma. I fotogrammi tardivi del vecchio modello vengono scartati per evitare salti dei collegamenti.

#### designER · Disposizione e verifica

- Prova sei disposizioni in anteprima. Scegli tra Intelligente, Gerarchica, Orizzontale, Verticale, Compatta e Radiale. Regola la spaziatura o limita l’intervento alla selezione.
- Sposta separatamente entità, etichette e cardinalità. Annullando un trascinamento ripristini la posizione iniziale. Il disegno e l’esportazione vettoriale usano la stessa geometria per i collegamenti ISA.
- La versione Standard controlla identificatori SQL, associazioni ripetute e tipi delle chiavi. L’analisi dell’impatto segnala possibili corrispondenze per nome negli altri editor. I nomi uguali non avviano modifiche automatiche.

#### translatER · Tabelle e chiavi

- L’editor relazionale dispone di una cronologia locale per annullare e ripetere le modifiche. Puoi rinominare tabelle e modificare colonne senza ricaricare il diagramma per tornare indietro.
- Conferma il nome della tabella con Invio. Nell’inserimento dei campi, Invio o una virgola completano la voce. Dal menu del campo puoi gestire chiavi primarie, esterne e riferimenti raggruppati.

#### noER · Raccolte di documenti

- Il nuovo pannello riunisce campi annidati, tipi degli elementi degli array, riferimenti e vincoli di obbligatorietà e unicità. Gli identificativi di raccolta e campo indirizzano la modifica al ramo corretto.
- Premi L per cambiare la modalità dei riferimenti. Ctrl o ⌘ con L resta disponibile per la barra degli indirizzi. Usa Ctrl o ⌘ con Maiusc e Z per ripetere una modifica.

#### designQT · Alberi delle interrogazioni

- Il nuovo controller conserva tutti gli undici operatori, inclusi join, raggruppamento e divisione. Canvas disegna schede e collegamenti, mentre i controlli modificabili gestiscono le espressioni.
- Usa L per ridisporre e centrare l’albero. Anche Ctrl o ⌘ con Maiusc e Z ripete una modifica. Puoi continuare ad aprire gli alberi salvati in JSON.

#### P2P · Modifiche condivise

- I quattro strumenti condividono una sessione. Ogni partecipante può lavorare in un editor diverso e controllare il proprio zoom, la vista e la selezione.
- Yjs registra le variazioni di singoli campi e testi. Se una persona rinomina un’entità mentre un’altra la sposta, le due modifiche possono essere unite. Nella stanza annulli le tue modifiche.
- Per i modelli grandi, le sessioni compatibili possono inviare prima un’anteprima e singole aree. Nelle parti pronte puoi modificare attributi e associazioni mentre arrivano gli altri dati. Le parti incomplete o superate restano protette.

#### Connessioni e sincronizzazione

- I blocchi mancanti vengono richiesti per identificativo di trasferimento. Al cambio di host le richieste in sospeso passano al nuovo host. I client precedenti possono usare una modalità compatibile.
- Prima di sostituire un modello sincronizzato, NKDB controlla identificativi duplicati, riferimenti non validi e cicli ISA. Esporta una copia locale prima di risolvere conflitti o lasciare la stanza.
- Un link P2P da solo non conserva il progetto in modo permanente. WebRTC dipende dalle regole della rete e dai servizi di inoltro disponibili. Salva una copia prima che esca l’ultimo partecipante.

#### Pagina iniziale e animazioni

- La pagina iniziale usa GSAP e Lenis per lo scorrimento, il movimento delle schede e la rifrazione. Continua a scorrere in fondo per entrare in Progetti. I cursori P2P della pagina iniziale sono dimostrativi.
- Anime.js coordina le transizioni dell’area di lavoro, i menu, i pannelli e le notifiche. La modalità automatica si adatta ai rallentamenti e alle preferenze di movimento ridotto. Le sessioni P2P sospendono le animazioni decorative.
- Inglese, italiano e cinese semplificato utilizzano gli stessi controlli. Evidenziazione del focus, risposta al puntatore e posizione dei menu sono state riviste per schermi piccoli e grandi.

#### Prestazioni e limiti

- Su uno stesso PC Windows con Chrome, l’apertura di una catena di 100 entità è passata da 311 ms nella 3.0.9 a circa 206 ms. Con 2500 entità è passata da 6,19 a 0,93 secondi. I valori sono le mediane di due prove per versione.
- I diagrammi densi richiedono più tempo. In un test separato della 4.0 su griglia, il 95º percentile del caricamento è stato di 4,14 secondi per 2500 entità e 6,83 per 5000. Hardware, connessione e struttura del diagramma influiscono sui risultati.
- Possono ancora verificarsi brevi pause al primo caricamento grafico o al ripristino dei dettagli dopo un trascinamento. In alcune prove l’apertura di designQT è stata più lenta. I test locali di collaborazione non prevedono le prestazioni tra reti diverse.

## [v3.0.9](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.9) · 2026-12-19

### EN · Automatic version sync and cleanup

- **Improvements** · New checkpoints sync automatically on linked workspaces. Check usage and remove local or shared versions separately.
- **UI & UX** · Large ER diagrams reuse node and key lookups and avoid repeated attribute layout calculations.

### IT · Sincronizzazione e pulizia delle versioni

- **Miglioramenti** · I nuovi salvataggi si sincronizzano automaticamente nei workspace collegati. Controlla lo spazio e rimuovi separatamente le versioni locali o condivise.
- **Interfaccia e usabilità** · I diagrammi ER grandi riutilizzano gli indici di nodi e chiavi e riducono i calcoli di disposizione degli attributi.

### ZH · 版本自动同步与空间清理

- **功能改进** · 已连接的工作区自动同步新版本，可查看空间用量，分别清理本地和共享版本。
- **界面与交互** · 大型 ER 图复用节点和键索引，减少重复的属性布局计算。

## [v3.0.8](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.8) · 2026-12-19

### EN · On-demand version sharing

- **Improvements** · Share selected checkpoints on a linked workspace. Browse the remote index and restore a version as a separate project.
- **UI & UX** · Reuse unchanged ER nodes, load canvas tools when needed and remove obsolete editor styles.

### IT · Versioni condivise su richiesta

- **Miglioramenti** · Condividi i salvataggi scelti del workspace collegato. Consulta l’indice remoto e ripristina una versione come progetto separato.
- **Interfaccia e usabilità** · Riutilizzo dei nodi ER invariati, caricamento degli strumenti su richiesta e rimozione degli stili obsoleti.

### ZH · 跨设备按需共享历史版本

- **功能改进** · 可在已连接的工作区共享指定版本。浏览远程目录，按需下载并恢复为独立项目。
- **界面与交互** · 复用未变化的 ER 节点，按需加载画布工具，清理废弃样式。

## [v3.0.7](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.7) · 2026-12-19

### EN · Reliable saves and lighter sync

- **Improvements** · Sync checks draft writes, sends only the current workspace and preserves concurrent insert positions. Export a full backup to include local history.
- **UI & UX** · Switch between cards and a list, check ER integrity and review individual conflicting values.

### IT · Salvataggi affidabili e sincronizzazione leggera

- **Miglioramenti** · La sincronizzazione verifica le bozze, invia solo il workspace attuale e conserva le posizioni degli inserimenti simultanei. Esporta un backup completo per includere la cronologia locale.
- **Interfaccia e usabilità** · Passa dalle schede alla lista, verifica il modello ER e scegli i singoli valori in conflitto.

### ZH · 保存可靠性与轻量同步

- **功能改进** · 同步前检查草稿写入，仅发送当前工作区，保留并发插入的位置。完整备份可包含本地历史。
- **界面与交互** · 支持项目卡片和列表切换、ER 完整性检查和字段冲突选择。

## [v3.0.6](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.6) · 2026-12-18

### EN · Interactive home page

- **UI & UX** · Explore four tool previews using the progress bar, touch or arrow keys. Layered scrolling and the logo entrance respect reduced motion.
- **Improvements** · The DB highlight keeps its full outline. Draggable NKDB keys return to their positions and stay clear of footer links.

### IT · Homepage interattiva

- **Interfaccia e usabilità** · Esplora i quattro strumenti con la barra di avanzamento, il tocco o i tasti freccia. Scorrimento e logo rispettano la riduzione del movimento.
- **Miglioramenti** · La luce sulle lettere DB non taglia il bordo. I tasti NKDB tornano in posizione dopo il trascinamento senza coprire i link.

### ZH · 首页交互与动效优化

- **界面与交互** · 进度条支持点击、触控和方向键切换四个工具预览。分层滚动和字标入场尊重减少动效设置。
- **功能改进** · 修复 DB 悬停时边缘裁切。底部 NKDB 键帽拖动后自动回位，并为页脚链接留出空间。

## [v3.0.5](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.5) · 2026-12-18

### EN · Private workspace sync

- **New features** · Connect an isolated workspace or create one on the private server. Edits sync both ways with session-only authorization.
- **Improvements** · Merge independent edits, review conflicts and retry offline changes. Find the new How to use guide in Settings.

### IT · Sincronizzazione del workspace privato

- **Novità** · Collega un workspace separato o creane uno sul server privato. Sincronizzazione bidirezionale con autorizzazione di sessione.
- **Miglioramenti** · Le modifiche indipendenti si uniscono, i conflitti si possono confrontare e la sincronizzazione riprende al ritorno della rete. Nuova guida nelle impostazioni.

### ZH · 私人服务器双向同步

- **新增功能** · 连接独立工作区或在私人服务器新建工作区。双向自动同步，授权仅保留在当前会话。
- **功能改进** · 自动合并独立修改、对比冲突版本、联网后重试。设置中新增使用指南。

## [v3.0.4](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.4) · 2026-12-17

### EN · Cloud merge and project recovery

- **New features** · WebDAV merges independent changes against a common version. Inspect pending edits and sync status from the toolbar.
- **Improvements** · Review movement in ER comparisons. Restore trashed projects or remove them permanently after 30 days. Windows downloads full installers.

### IT · Sincronizzazione e recupero

- **Novità** · WebDAV unisce le modifiche indipendenti rispetto alla versione comune. Controlla stato e modifiche in attesa dalla barra.
- **Miglioramenti** · Confronta gli spostamenti ER. Ripristina i progetti o eliminali definitivamente dopo 30 giorni. Windows scarica il pacchetto completo.

### ZH · 云端合并与项目恢复

- **新增功能** · WebDAV 根据共同版本合并独立修改，在工具栏查看待上传修改和同步状态。
- **功能改进** · 版本比较显示 ER 节点移动。回收站支持恢复，满 30 天可永久删除。Windows 更新使用完整安装包。

## [v3.0.3](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.3) · 2026-12-17

### EN · Two-way cloud sync, macOS and shared history

- **New features** · Compare ER versions visually. Sync project edits in both directions with WebDAV and pause on conflicts. Secure browser profiles can remember encrypted authorization.
- **Collaboration** · Save and restore all four tools together. Review room activity and delegate editor disconnection to admins.
- **Improvements** · Add a title, school and contents to reports. Export Word documents with diagrams and page numbers.
- **UI & UX** · Switch project tabs, find ER objects with Ctrl+K and install the app from Projects. New nodes look for free space.
- **New features** · One macOS Universal ZIP includes Standard, Exam, a shared DMG and three installation guides. Both apps use ad-hoc signatures without Apple notarization.

### IT · Cloud bidirezionale, macOS e cronologia condivisa

- **Novità** · Confronta le versioni ER sul diagramma. Sincronizza il progetto in entrambe le direzioni con WebDAV. In caso di conflitto la sincronizzazione si ferma. I profili sicuri possono ricordare l’accesso cifrato.
- **Collaborazione** · Salva e ripristina insieme i quattro strumenti. Consulta le attività e delega agli amministratori la disconnessione degli editor.
- **Miglioramenti** · Personalizza titolo e scuola. Esporta la relazione Word con indice, diagramma e numeri di pagina.
- **Interfaccia e usabilità** · Cambia scheda, cerca elementi ER con Ctrl+K e installa da Progetti. I nuovi nodi cercano spazio libero.
- **Novità** · Un solo ZIP macOS Universal contiene Standard, Exam, un DMG comune e tre guide. Firma ad hoc senza autenticazione notarile Apple.

### ZH · 双向云同步、macOS 与共享历史

- **新增功能** · 图形对比 ER 版本。WebDAV 支持双向同步，冲突时暂停，可在安全的浏览器环境中加密保存授权。
- **多人协作** · 共享四工具版本，房主可恢复并回退。查看会话动态，委派管理员断开编辑者。
- **功能改进** · 自定义报告标题和学校信息，导出包含目录、ER 图和页码的 Word 文档。
- **界面与交互** · 支持项目标签切换、Ctrl+K 查找 ER 元素和项目页安装入口。新增节点优先放在空位。
- **新增功能** · macOS Universal 压缩包含标准版、考试版、共用 DMG 和三语手册。两个应用采用临时签名，未经 Apple 公证。

## [v3.0.2](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.2) · 2026-12-17

### EN · Project history and save notifications

- **Improvements** · Compare manual saves on each project card and restore in place with a recovery point.
- **Collaboration** · Set your name when creating a room. Participants receive a local save notification with the initiator’s name.
- **New features** · WebDAV accepts HTTP after a cleartext warning. Prefer HTTPS. Replace cloud files with strong ETag checks.

### IT · Cronologia progetti e notifiche di salvataggio

- **Miglioramenti** · Confronta i salvataggi dalla scheda del progetto e ripristina sul posto con un punto di recupero.
- **Collaborazione** · Scegli il nome alla creazione della stanza. Ogni partecipante riceve una notifica locale con il nome di chi ha avviato il salvataggio.
- **Novità** · WebDAV accetta HTTP dopo un avviso sulla trasmissione in chiaro. Preferisci HTTPS. Sostituisci file cloud con controllo ETag forte.

### ZH · 项目历史与保存提示

- **功能改进** · 展开项目卡片可对比手动保存记录，原位恢复前保留恢复点。
- **多人协作** · 创建房间时可设置昵称。成员收到包含发起人昵称的本机保存提示。
- **新增功能** · WebDAV 支持确认明文风险后使用 HTTP，推荐 HTTPS。替换云端文件时校验强 ETag。

## [v3.0.1](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.1) · 2026-12-17

### EN · ER reports and shared saves

- **New features** · Import ER diagrams from Projects or Report into a separate project. Export reports with relationship roles and cardinalities as HTML or print to PDF.
- **Collaboration** · Set a display name when joining. Save for everyone shows how many online participants confirmed encrypted local storage.
- **Bug fixes** · Fixed collaborator outlines, relationship endpoints and missing first notes. Reduced edit batching delays.
- **Improvements** · Get a reminder before leaving modified work. Accept a website update to save first, or defer it.
- **UI & UX** · Updated responsive layouts, navigation, keyboard focus and the N&K icon.
- **New features** · Docker Private Server supports optional server-side WebDAV. Export existing projects before changing storage.

### IT · Relazioni ER e salvataggi condivisi

- **Novità** · Importa un diagramma ER da Progetti o Relazione in un nuovo progetto. Esporta la relazione con ruoli e cardinalità in HTML o stampa in PDF.
- **Collaborazione** · Scegli il nome entrando nella stanza. Salva per tutti mostra quante persone online hanno confermato il salvataggio locale cifrato.
- **Correzioni** · Corretti i contorni delle selezioni, le estremità delle linee e la sincronizzazione della prima nota. Ridotta la latenza delle modifiche.
- **Miglioramenti** · Ricevi un avviso prima di uscire con modifiche. Salva e aggiorna il sito oppure rimanda.
- **Interfaccia e usabilità** · Aggiornati layout adattivi, navigazione, focus da tastiera e icona N&K.
- **Novità** · Il server privato Docker supporta WebDAV lato server. Esporta i progetti prima di cambiare archivio.

### ZH · ER 报告与协作保存

- **新增功能** · 从项目中心或报告页导入 ER 图，独立生成含角色与基数的报告，支持 HTML 导出和打印为 PDF。
- **多人协作** · 加入时设置昵称。全员保存会显示已确认写入本机加密快照的在线人数。
- **问题修复** · 修复协作选框错位、关系连线间隙和首条便签漏同步，缩短编辑等待时间。
- **功能改进** · 关闭前提醒未手动保存的编辑。网站发现新版本时可先保存再更新，或稍后处理。
- **界面与交互** · 优化屏幕适配、导航、键盘焦点与 N&K 图标。
- **新增功能** · Docker 私人服务器可配置服务端 WebDAV，切换存储前请先导出项目。

## [v3.0.0](https://github.com/NyxKy-N/deepDB/releases/tag/v3.0.0) · 2026-12-16

### EN · NKDB, project recovery and canvas navigation

- **New features** · Create a checked backup in Settings with an optional password. Projects can also upload a plain JSON copy to a trusted HTTPS WebDAV server.
- **UI & UX** · The NK.DB homepage uses purple accents. Use the minimap to navigate large diagrams.
- **Compatibility** · Export existing projects before upgrading. Windows x64 Standard and Exam use separate profiles. Docker users can keep the existing data volume.

### IT · NKDB, recupero dei progetti e navigazione sulla tela

- **Novità** · Crea un backup verificato nelle impostazioni con una password facoltativa. Da Progetti puoi caricare una copia JSON in chiaro su un server WebDAV HTTPS fidato.
- **Interfaccia e usabilità** · La pagina iniziale NK.DB usa il viola. Usa la minimappa per navigare nei diagrammi estesi.
- **Compatibilità** · Esporta i progetti prima di aggiornare. Standard ed Exam per Windows x64 usano profili separati. Con Docker puoi mantenere il volume dei dati esistente.

### ZH · NKDB、项目恢复与画布导航

- **新增功能** · 在设置中创建经过校验的备份，可选密码保护。项目页也可向可信的 HTTPS WebDAV 服务器上传明文 JSON 副本。
- **界面与交互** · 首页改用 NK.DB 字标和紫色强调色。可通过缩略图在大型模型中定位。
- **兼容性** · 升级前请先导出项目。Windows x64 标准版与考试版使用独立配置。Docker 可沿用原有数据卷。

## [v2.3.7](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.7) · 2026-12-16

### EN · Release history and draft recovery

- **New features** · Open About to search offline release history by version, year or category and share a link to a specific release.
- **Bug fixes** · Conflicting edits from stale tabs are saved in a recovery project. Concurrent snapshots now use atomic writes.
- **Bug fixes** · Improved offline reloads, project import errors and fast page switches.
- **Compatibility** · Windows x64 Standard and Clean are distributed as installers. Export projects before switching editions.

### IT · Cronologia delle versioni e recupero delle bozze

- **Novità** · Da Informazioni puoi cercare le versioni anche offline per numero, anno o categoria e condividere il link a una versione.
- **Correzioni** · Le modifiche in conflitto tra schede vengono salvate in un progetto di recupero. Il salvataggio delle versioni è ora atomico.
- **Correzioni** · Migliorati il ricaricamento offline, gli errori di importazione e i passaggi rapidi tra pagine.
- **Compatibilità** · Le edizioni Standard e Clean per Windows x64 sono disponibili come programmi di installazione. Esporta i progetti prima di cambiare edizione.

### ZH · 版本历史与草稿恢复

- **新增功能** · 从关于页面打开离线更新日志，可按版本、年份或类别查找，并分享指定版本链接。
- **问题修复** · 其他标签页已更新草稿时，冲突编辑会另存为恢复项目。每次保存历史快照使用独立事务，避免并发写入丢失记录。
- **问题修复** · 改善离线刷新、项目导入错误提示和快速切换页面时的稳定性。
- **兼容性** · Windows x64 标准版与纯净版均提供安装程序。切换版本前请先导出项目。

## [v2.3.6](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.6) · 2026-12-16

### EN · Concurrent editing and a simpler workspace

- **Collaboration** · Edits to distinct fields merge independently. Moving an entity and renaming it at the same time preserves both changes. Undo targets your own edits.
- **Breaking changes** · Export a copy before upgrading. All participants need to upgrade and start a new room because older invitations are incompatible.
- **UI & UX** · Projects and Report remain in the workspace. Display, nickname, shortcuts and the glossary are now together in Settings. Light, dark and high contrast themes share consistent controls.
- **Removed** · SQL Lab, NormalizER, Document Lab, Practice and Model Lab have left the workspace. Existing project data is retained.
- **Compatibility** · Windows x64 offers Standard and Clean editions, each with separate local storage. Export and import a project to transfer it between editions. A Linux AMD64 Docker image is also available.

### IT · Modifiche simultanee e spazio di lavoro semplificato

- **Collaborazione** · Le modifiche a campi distinti si uniscono separatamente. Se un partecipante sposta un’entità e un altro la rinomina, entrambe le modifiche restano. Annulla agisce sulle tue modifiche.
- **Modifiche incompatibili** · Esporta una copia prima di aggiornare. Tutti i partecipanti devono aggiornare e creare una nuova stanza perché gli inviti precedenti non sono compatibili.
- **Interfaccia e usabilità** · Progetti e Relazione restano nello spazio di lavoro. Aspetto, nome utente, scorciatoie e glossario sono nelle impostazioni. I temi chiaro, scuro e ad alto contrasto condividono controlli coerenti.
- **Funzioni rimosse** · SQL Lab, NormalizER, Document Lab, Esercizi e Model Lab sono stati rimossi dallo spazio di lavoro. I dati dei progetti esistenti sono conservati.
- **Compatibilità** · Su Windows x64 le edizioni Standard e Clean hanno archivi locali separati. Esporta e importa il progetto per trasferirlo tra edizioni. È disponibile anche un’immagine Docker Linux AMD64.

### ZH · 并发编辑与精简工作区

- **多人协作** · 按字段合并修改。一个人移动实体、另一个人同时改名时，两项修改都能保留。撤销针对自己的编辑。
- **不兼容变更** · 升级前先导出项目副本。旧邀请不兼容，所有成员升级后需新建协作房间。
- **界面与交互** · 工作区保留项目和报告，显示、昵称、快捷键和术语表移到设置中。浅色、深色和高对比度主题使用统一控件。
- **已移除功能** · 工作区移除 SQL Lab、NormalizER、Document Lab、练习和 Model Lab，已有项目数据保留。
- **兼容性** · Windows x64 提供标准版和纯净版，分别使用独立存储。跨版本迁移请先导出再导入。另提供 Linux AMD64 Docker 镜像。

## [v2.3.4](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.4) · 2026-12-16

### EN · Four editors in one room

- **Collaboration** · One invitation covers designER, translatER, noER and designQT. Members can work in different tools without following each other’s page changes.
- **Improvements** · The ER source stays up to date in translatER while manually edited tables remain separate.

### IT · Quattro editor in una stanza

- **Collaborazione** · Un solo invito comprende designER, translatER, noER e designQT. I partecipanti possono lavorare in strumenti diversi e cambiare pagina indipendentemente.
- **Miglioramenti** · Il modello ER di origine si aggiorna in translatER mantenendo separate le tabelle modificate a mano.

### ZH · 一个房间共享四个编辑器

- **多人协作** · 一条邀请链接可共享四个编辑器。每个成员可以独立切换页面，同时编辑不同工具中的内容。
- **功能改进** · translatER 可查看更新后的 ER 来源，手工编辑的表格独立保留。

## [v2.3.3](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.3) · 2026-12-15

### EN · Stable sidebar and grouped tools

- **Bug fixes** · The Projects sidebar scrolls independently and keeps its height when the page content changes.
- **UI & UX** · Canvas commands are grouped by editing, layout, view and export, with selection hints and clearer PNG options.

### IT · Barra laterale stabile e strumenti raggruppati

- **Correzioni** · La barra laterale dei progetti scorre autonomamente e mantiene l’altezza quando cambia il contenuto.
- **Interfaccia e usabilità** · I comandi della tela sono divisi in modifica, disposizione, vista ed esportazione, con suggerimenti sulla selezione e opzioni PNG più chiare.

### ZH · 固定侧栏与画布工具分组

- **问题修复** · 项目侧栏可独立滚动，切换内容长短不同的页面时保持高度稳定。
- **界面与交互** · 画布工具按编辑、布局、视图、导出分组，增加选择提示并简化 PNG 选项。

## [v2.3.2](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.2) · 2026-12-15

### EN · Consistent colours across tools

- **UI & UX** · Project pages, editor controls and the minimap now follow the same palette when you switch tools.

### IT · Colori coerenti tra gli strumenti

- **Interfaccia e usabilità** · Pagine dei progetti, comandi degli editor e minimappa mantengono la stessa tavolozza quando cambi strumento.

### ZH · 统一工作区配色

- **界面与交互** · 项目页、编辑器控件和缩略图采用同一套配色，切换工具时颜色更连贯。

## [v2.3.1](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.1) · 2026-12-15

### EN · Sharper text and clearer feedback

- **Bug fixes** · SQL Lab aligned highlighted text with the input area to keep queries sharp while typing.
- **UI & UX** · Simpler project controls and revised labels in all three languages make actions easier to identify on smaller screens.

### IT · Testo nitido e indicazioni più chiare

- **Correzioni** · SQL Lab ha allineato il testo evidenziato all’area di immissione per mantenere nitide le query durante la digitazione.
- **Interfaccia e usabilità** · Comandi dei progetti più semplici ed etichette riviste nelle tre lingue facilitano l’uso sugli schermi piccoli.

### ZH · 文字清晰度与操作反馈

- **问题修复** · 修正 SQL Lab 高亮层与输入区的对齐，解决输入查询时文字发虚的问题。
- **界面与交互** · 精简项目操作并调整三种语言的标签，让小屏幕上的操作更易辨认。

## [v2.3.0](https://github.com/NyxKy-N/deepDB/releases/tag/v2.3.0) · 2026-12-15

### EN · Project workspace and shared cursors

- **New features** · Manage projects and saved versions in one place. This release also introduced SQL, normalisation, document and practice tools alongside reports.
- **Collaboration** · See other editors’ cursors, share a read-only preview or configure encrypted room backups on a private Docker server.

### IT · Progetti e cursori condivisi

- **Novità** · Gestisci progetti e versioni salvate in un unico spazio. Questa versione ha introdotto strumenti SQL, di normalizzazione, per documenti ed esercizi, oltre alle relazioni.
- **Collaborazione** · Visualizza i cursori degli altri partecipanti, condividi un’anteprima in sola lettura o configura backup cifrati su un server Docker privato.

### ZH · 项目工作区与协作光标

- **新增功能** · 集中管理项目和已保存版本。这一版还引入了 SQL、规范化、文档、练习和报告工具。
- **多人协作** · 可以查看其他成员的光标、分享只读预览，或在私人 Docker 服务器配置加密房间备份。

## [v1.5.27](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.27) · 2026-12-15

### EN · Host handover

- **Collaboration** · If the host leaves, another connected editor takes over. Reopen the original invitation to retrieve the latest shared diagram from the active room.

### IT · Passaggio del ruolo di organizzatore

- **Collaborazione** · Se l’organizzatore esce, un altro partecipante connesso subentra. Riapri l’invito originale per ricevere il diagramma aggiornato dalla stanza attiva.

### ZH · 房主交接

- **多人协作** · 房主离开后，由仍在线的编辑者接管。原房主可重新打开邀请，从活跃房间获取最新图。

## [v1.5.26](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.26) · 2026-12-15

### EN · Edit an ER diagram together

- **Collaboration** · Invite others to edit in designER while the host stays connected. A relay provides another path when a direct connection fails.
- **Security** · Messages sent through the fallback relay are encrypted. Anyone with an edit link can change the diagram, so share it only with trusted people.
- **Compatibility** · A downloadable Docker image lets you host the web app on your own server.

### IT · Modifica condivisa del diagramma ER

- **Collaborazione** · Invita altri utenti a modificare il modello in designER mentre l’organizzatore è connesso. Se la connessione diretta fallisce è disponibile un relay.
- **Sicurezza** · I messaggi inviati tramite il relay sono cifrati. Chi ha il link di modifica può intervenire sul diagramma, quindi condividilo solo con persone fidate.
- **Compatibilità** · Un’immagine Docker scaricabile consente di ospitare l’applicazione sul proprio server.

### ZH · 多人共同编辑 ER 图

- **多人协作** · 房主在线时可邀请其他人一起编辑 designER，直连失败时可尝试中继。
- **安全改进** · 通过备用中继发送的消息会加密。持有编辑链接的人都能修改图，请只分享给可信成员。
- **兼容性** · 新增可下载的 Docker 镜像，方便在自己的服务器上部署网页。

## [v1.5.25](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.25) · 2026-12-15

### EN · Live ER previews

- **Collaboration** · Share a read-only link to a live ER diagram while the sharing page remains open.
- **Bug fixes** · Clicking outside a name field saves the rename. Subattributes have independent cardinalities and adding an attribute disturbs fewer existing positions.

### IT · Anteprima ER in tempo reale

- **Collaborazione** · Condividi un collegamento in sola lettura al diagramma ER in tempo reale finché la pagina rimane aperta.
- **Correzioni** · Un clic fuori dal campo salva il nuovo nome. I sottoattributi hanno cardinalità proprie e l’aggiunta di attributi sposta meno elementi.

### ZH · 实时预览 ER 图

- **多人协作** · 分享页面保持打开时，其他人可通过只读链接实时查看 ER 图。
- **问题修复** · 点击空白处也会保存新名称。子属性可单独设置基数，新增属性对原有布局的影响更小。

## [v1.5.24](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.24) · 2026-11-30

### EN · Foreign key prefixes

- **Bug fixes** · Uppercase entity names such as PAZIENTE now produce consistent lowercase foreign key prefixes in relational schemas.

### IT · Prefissi delle chiavi esterne

- **Correzioni** · I nomi di entità in maiuscolo come PAZIENTE producono prefissi minuscoli coerenti per le chiavi esterne dello schema relazionale.

### ZH · 外键前缀大小写修复

- **问题修复** · PAZIENTE 等全大写实体名在关系模式中会生成大小写一致的小写外键前缀。

## [v1.5.23](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.23) · 2026-11-30

### EN · Cleaner diagrams and key labels

- **Bug fixes** · Attribute stems meet rounded entity corners correctly. Composite key dots stay visible at the border.
- **Improvements** · Automatic layout in designER, noER and designQT reduces overlaps. Grouped keys are easier to read in translatER exports.

### IT · Diagrammi e chiavi più leggibili

- **Correzioni** · I tratti degli attributi si raccordano agli angoli arrotondati delle entità. I punti delle chiavi composte restano visibili sul bordo.
- **Miglioramenti** · La disposizione automatica in designER, noER e designQT riduce le sovrapposizioni. Le chiavi raggruppate sono più leggibili nelle esportazioni di translatER.

### ZH · 减少节点重叠与键标记错位

- **问题修复** · 属性线更准确地连接实体圆角，复合键端点不再被边框遮挡。
- **功能改进** · 优化三个图形编辑器的自动布局，减少节点重叠。translatER 导出结果中的分组键也更易读。

## [v1.5.22](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.22) · 2026-11-29

### EN · ISA direction and key notation

- **Breaking changes** · To draw an ISA link, select the child first and the parent second. This reverses the order used in 1.5.21.
- **UI & UX** · An arc groups the stems of a composite key. An external identifier uses a bar and a terminal dot.

### IT · Direzione ISA e notazione delle chiavi

- **Modifiche incompatibili** · Per creare un collegamento ISA seleziona prima il figlio e poi il padre. L’ordine è inverso rispetto alla versione 1.5.21.
- **Interfaccia e usabilità** · Un arco raggruppa i tratti di una chiave composta. Una barra con un punto finale indica l’identificatore esterno.

### ZH · ISA 连接方向与键标记

- **不兼容变更** · 创建 ISA 时先选子实体，再选父实体。与 1.5.21 的点击顺序相反。
- **界面与交互** · 复合键使用圆弧串联属性线，外部标识符使用横杆与端点标示。

## [v1.5.21](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.21) · 2026-11-29

### EN · Editing identifiers and inheritance

- **New features** · Model recursive relationships with role names and use a component of a composite attribute as a primary key.
- **Bug fixes** · Deleting a selected attribute targets the correct field. More canvas and inspector edits now have an undo step, and empty ISA groups are cleaned up.

### IT · Identificatori e generalizzazioni

- **Novità** · Assegna nomi ai ruoli nelle associazioni ricorsive e usa una componente di un attributo composto come chiave primaria.
- **Correzioni** · La cancellazione agisce sull’attributo selezionato. Più modifiche sulla tela e nell’ispettore si possono annullare e i gruppi ISA vuoti vengono rimossi.

### ZH · 标识符与继承编辑

- **新增功能** · 递归联系可填写角色名称，复合属性的子属性也可作为主键。
- **问题修复** · 删除操作会作用于选中的属性，更多画布和面板编辑可以撤销，空 ISA 分组会自动清理。

## [v1.5.20](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.20) · 2026-10-30

### EN · Desktop packaging notes

- **Improvements** · The Mac package documentation was revised in English. Windows users could still choose the installer or portable executable.

### IT · Istruzioni per i pacchetti desktop

- **Miglioramenti** · Le istruzioni in inglese del pacchetto Mac sono state riviste. Su Windows restava la scelta tra installazione ed eseguibile portatile.

### ZH · 桌面包说明

- **功能改进** · 更新了 Mac 包内的英文说明，Windows 继续提供安装版与便携版。

## [v1.5.19](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.19) · 2026-10-30

### EN · Desktop download choices

- **Compatibility** · The release offered separate Windows installer and portable packages and introduced desktop packages for Mac users.

### IT · Scelta dei pacchetti desktop

- **Compatibilità** · La versione offriva pacchetti Windows distinti per installazione e uso portatile e introduceva pacchetti desktop per Mac.

### ZH · 桌面下载选项

- **兼容性** · 这一版区分了 Windows 安装包和便携包，并开始提供 Mac 桌面包。

## [v1.5.18](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.18) · 2026-10-30

### EN · Windows updates and ER imports

- **New features** · The installed Windows app can check GitHub for a new version and download the update from Settings.
- **Bug fixes** · Importing .er files preserves optional attributes marked (0,1). Plain attributes no longer receive a spurious cardinality badge.

### IT · Aggiornamenti Windows e importazione ER

- **Novità** · L’app installata su Windows può cercare nuove versioni su GitHub e scaricare l’aggiornamento dalle impostazioni.
- **Correzioni** · L’importazione dei file .er conserva gli attributi opzionali (0,1). Gli attributi semplici non mostrano più una cardinalità superflua.

### ZH · Windows 更新与 ER 导入

- **新增功能** · Windows 安装版可从设置中检查 GitHub 上的新版本并下载更新。
- **问题修复** · 导入 .er 文件时保留可选属性的 (0,1) 基数，普通属性不再多出基数标记。

## [v1.5.17](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.17) · 2026-10-30

### EN · Desktop window controls

- **UI & UX** · The Windows app gained its own title bar and window controls. A new icon identifies it on the desktop and in browser tabs.

### IT · Controlli della finestra desktop

- **Interfaccia e usabilità** · L’app Windows ha una barra del titolo e comandi propri. Una nuova icona la identifica sul desktop e nelle schede del browser.

### ZH · 桌面窗口控件

- **界面与交互** · Windows 应用增加自有标题栏和窗口控件，桌面与浏览器标签页使用新的识别图标。

## [v1.5.16](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.16) · 2026-10-30

### EN · Windows portable edition

- **Compatibility** · Run the bundled editors from a single Windows executable without configuring a browser or installing Node.js.

### IT · Edizione portatile per Windows

- **Compatibilità** · Avvia gli editor da un solo eseguibile Windows senza configurare il browser o installare Node.js.

### ZH · Windows 便携版

- **兼容性** · 打开一个 Windows 可执行文件即可使用内置编辑器，无需配置浏览器或安装 Node.js。

## [v1.5.14](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.14) · 2026-10-29

### EN · Key details and mobile controls

- **UI & UX** · Select a composite or foreign key to read its details in a centred panel.
- **Bug fixes** · Generalisation menus stay open after a click. On phones the zoom control no longer covers the bottom dock.

### IT · Dettagli delle chiavi e controlli mobili

- **Interfaccia e usabilità** · Seleziona una chiave composta o esterna per leggerne i dettagli in un pannello centrale.
- **Correzioni** · Il menu delle generalizzazioni resta aperto dopo il clic. Sul telefono lo zoom non copre più la barra inferiore.

### ZH · 键详情与移动端控件

- **界面与交互** · 点击复合键或外键，在居中面板中查看详情。
- **问题修复** · 修复泛化菜单点击后立即关闭的问题，移动端缩放控件也不再覆盖底栏。

## [v1.5.13](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.13) · 2026-10-29

### EN · Back to the top

- **UI & UX** · Selecting the DB logo on the homepage closes the menu and scrolls back to the top.

### IT · Torna in alto

- **Interfaccia e usabilità** · Selezionando il logo DB nella pagina iniziale, il menu si chiude e la pagina torna in alto.

### ZH · 快速返回页首

- **界面与交互** · 点击首页的 DB 标志会收起菜单并返回顶部。

## [v1.5.12](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.12) · 2026-10-29

### EN · Undoable automatic layout

- **Improvements** · Entities are arranged in layers with relationship diamonds between them. Straight lines make paths easier to follow.
- **New features** · Undo an automatic layout to recover the positions you arranged by hand.

### IT · Disposizione automatica annullabile

- **Miglioramenti** · Le entità sono organizzate a livelli, con i rombi delle associazioni tra i livelli. I tratti rettilinei facilitano la lettura.
- **Novità** · Annulla la disposizione automatica per recuperare le posizioni impostate a mano.

### ZH · 自动布局支持撤销

- **功能改进** · 实体按层排列，联系菱形移到层间空隙，直线连接方便追踪路径。
- **新增功能** · 不满意自动布局时，可以撤销并恢复手工摆放的位置。

## [v1.5.11](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.11) · 2026-10-28

### EN · Load tools as needed

- **Performance** · Editor scripts load when their page opens, reducing the work needed to start the site.
- **UI & UX** · Secondary menus close when you drag or zoom. A layered layout makes the reading direction of diagrams clearer.

### IT · Strumenti caricati su richiesta

- **Prestazioni** · Gli script degli editor si caricano all’apertura della pagina corrispondente, riducendo il lavoro iniziale.
- **Interfaccia e usabilità** · I sottomenu si chiudono con il trascinamento o lo zoom. La disposizione a livelli rende più chiaro il verso di lettura.

### ZH · 工具按需加载

- **性能优化** · 进入相应页面时才加载编辑器脚本，减少首次打开网站时的处理量。
- **界面与交互** · 拖动或缩放时自动收起二级菜单，分层布局让图的阅读方向更明确。

## [v1.5.10](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.10) · 2026-10-28

### EN · A mobile workspace

- **UI & UX** · On narrow screens a compact header and bottom dock bring zoom, panel toggles and common actions within reach.

### IT · Area di lavoro per dispositivi mobili

- **Interfaccia e usabilità** · Sugli schermi stretti una testata compatta e una barra inferiore riuniscono zoom, pannelli e azioni frequenti.

### ZH · 移动工作区重排

- **界面与交互** · 窄屏采用紧凑页头，缩放、侧栏开关和常用操作集中到底部。

## [v1.5.9](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.9) · 2026-10-28

### EN · Keys inherited through relationships

- **Bug fixes** · When an entity has no identifier of its own, a foreign key introduced through a relationship can identify the resulting table.

### IT · Chiavi derivate dalle associazioni

- **Correzioni** · Se un’entità non ha un identificatore proprio, una chiave esterna introdotta da un’associazione può identificare la tabella risultante.

### ZH · 联系产生的外键可作为主键

- **问题修复** · 当实体没有自身标识符时，联系引入的外键可以在关系模式中标识对应的表。

## [v1.5.8](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.8) · 2026-10-28

### EN · More space on phones

- **UI & UX** · Toolbars wrap and quick actions scroll. On phones the ER and noER legends no longer overlap the controls.

### IT · Più spazio sul telefono

- **Interfaccia e usabilità** · Le barre vanno a capo e le azioni rapide scorrono. Sui telefoni le legende di ER e noER non coprono più i comandi.

### ZH · 手机画布减少遮挡

- **界面与交互** · 工具栏可以换行，快捷操作可滚动，手机上的 ER 和 noER 图例不再与控件重叠。

## [v1.5.7](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.7) · 2026-10-28

### EN · Clearer key roles

- **Bug fixes** · An identifying foreign key is shown as a primary key when it stands alone. With other identifiers it appears as part of a composite key.

### IT · Ruoli delle chiavi più chiari

- **Correzioni** · Una chiave esterna identificante viene mostrata come primaria se è l’unica. Con altri identificatori compare nella chiave composta.

### ZH · 区分主键与复合键

- **问题修复** · 外键单独标识实体时显示为主键，与其他标识符共同使用时显示为复合键的一部分。

## [v1.5.6](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.6) · 2026-10-28

### EN · A lighter workspace

- **UI & UX** · Attribute markers in the inspector match the circles on the diagram, making it easier to identify a field.
- **Removed** · This release retired the dark theme and its controls in favour of a warm light palette.

### IT · Un’area di lavoro chiara

- **Interfaccia e usabilità** · Gli indicatori degli attributi nell’ispettore riprendono i cerchi del diagramma per facilitare il riconoscimento dei campi.
- **Funzioni rimosse** · In questa versione il tema scuro e i suoi controlli sono stati rimossi a favore di una tavolozza chiara.

### ZH · 浅色工作区

- **界面与交互** · 属性面板使用与图中一致的圆点标记，更容易找到对应字段。
- **已移除功能** · 这一版移除了深色主题及切换控件，改用暖色浅色界面。

## [v1.5.5](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.5) · 2026-10-28

### EN · Reliable File menu

- **Bug fixes** · The canvas no longer intercepts clicks on File commands. The workspace menu stays aligned to the right.

### IT · Menu File accessibile

- **Correzioni** · La tela non intercetta più i clic sui comandi del menu File. Il menu dell’area di lavoro resta allineato a destra.

### ZH · 文件菜单可正常点击

- **问题修复** · 画布不再拦截文件菜单的点击，工作区菜单也能保持右侧对齐。

## [v1.5.4](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.4) · 2026-10-28

### EN · Canvas colours follow settings

- **Bug fixes** · Lines, attribute circles, cardinalities, ISA markers and noER reference arrows no longer retain the previous blue accent.

### IT · Colori della tela coerenti

- **Correzioni** · Linee, cerchi degli attributi, cardinalità, simboli ISA e frecce di riferimento di noER non conservano più il blu precedente.

### ZH · 画布跟随强调色

- **问题修复** · 连线、属性圆点、基数、ISA 标记与 noER 引用箭头不再残留原先的蓝色。

## [v1.5.3](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.3) · 2026-10-28

### EN · Seven accent colours

- **New features** · Pick an accent in Settings. Buttons, tabs, focus indicators and diagram legends follow your choice.
- **UI & UX** · Vector icons keep tool symbols sharp when the interface is enlarged.

### IT · Sette colori di accento

- **Novità** · Scegli il colore di accento nelle impostazioni. Pulsanti, schede, indicatori di messa a fuoco e legende lo adottano.
- **Interfaccia e usabilità** · Le icone vettoriali restano nitide quando ingrandisci l’interfaccia.

### ZH · 七种强调色

- **新增功能** · 在设置中选择强调色，按钮、标签页、焦点提示和图例会同步更新。
- **界面与交互** · 工具图标改用矢量绘制，放大界面时更清晰。

## [v1.5.2](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.2) · 2026-10-28

### EN · Navigation in one bar

- **UI & UX** · The top-right control expands in place to show page links. Floating panels separate tools from the drawing area.

### IT · Navigazione in una sola barra

- **Interfaccia e usabilità** · Il controllo in alto a destra si espande per mostrare i collegamenti. I pannelli mobili separano gli strumenti dal disegno.

### ZH · 导航合并到一栏

- **界面与交互** · 右上角导航原地展开页面链接，浮动面板让工具与绘图区的边界更清楚。

## [v1.5.1](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.1) · 2026-10-28

### EN · A smaller menu

- **UI & UX** · The menu opens beside its button on desktop and mobile. Settings moves inside it, leaving the page visible.

### IT · Un menu più compatto

- **Interfaccia e usabilità** · Il menu si apre accanto al pulsante su computer e telefono. Le impostazioni sono nel menu e la pagina resta visibile.

### ZH · 更轻巧的菜单

- **界面与交互** · 桌面和手机上的菜单改为紧邻按钮展开，设置收进菜单，打开时仍能看到当前页面。

## [v1.5.0](https://github.com/NyxKy-N/deepDB/releases/tag/v1.5.0) · 2026-10-28

### EN · Shared navigation and About

- **New features** · Open the shared menu to switch tools or visit About for project and author information.
- **UI & UX** · Pages, controls and overlays now use the same typography and styling as the landing page.

### IT · Menu comune e informazioni

- **Novità** · Apri il menu comune per cambiare strumento o consultare la pagina con le informazioni sul progetto e sull’autore.
- **Interfaccia e usabilità** · Pagine, controlli e finestre in sovrimpressione riprendono tipografia e stile della pagina iniziale.

### ZH · 统一导航和关于页面

- **新增功能** · 通过统一菜单切换工具，或前往关于页面了解项目和作者。
- **界面与交互** · 页面、控件与浮层延续首页的字体和视觉风格。

## [v1.4.0](https://github.com/NyxKy-N/deepDB/releases/tag/v1.4.0) · 2026-10-28

### EN · A new homepage

- **UI & UX** · Large type, a scrolling presentation and direct links to the editors introduce each tool as you move down the page.

### IT · Una nuova pagina iniziale

- **Interfaccia e usabilità** · Titoli grandi, una presentazione a scorrimento e collegamenti diretti agli editor illustrano gli strumenti lungo la pagina.

### ZH · 首页重新设计

- **界面与交互** · 首页采用大标题和滚动展示，逐一介绍工具并提供进入编辑器的链接。

## [v1.3.0](https://github.com/NyxKy-N/deepDB/releases/tag/v1.3.0) · 2026-10-28

### EN · Interactive model previews

- **New features** · Compare four views of one model on the homepage. Browse examples and try the interactive playground before opening an editor.

### IT · Anteprime interattive dei modelli

- **Novità** · Confronta quattro viste dello stesso modello nella pagina iniziale. Esplora gli esempi e prova l’area interattiva prima di aprire un editor.

### ZH · 交互式模型预览

- **新增功能** · 首页可以切换同一模型的四种视图，浏览案例，在进入编辑器前先动手体验。

## [v1.2.0](https://github.com/NyxKy-N/deepDB/releases/tag/v1.2.0) · 2026-10-28

### EN · Stable attribute connections

- **Bug fixes** · Dragging an attribute around an entity or relationship keeps its line attached to the correct owner.

### IT · Attributi collegati correttamente

- **Correzioni** · Spostando un attributo attorno a un’entità o associazione, la linea resta collegata all’elemento corretto.

### ZH · 拖动属性时保持连接

- **问题修复** · 在实体或联系周围拖动属性时，连线会跟随移动并保持连接到正确的对象。

## [v1.1.1](https://github.com/NyxKy-N/deepDB/releases/tag/v1.1.1) · 2026-10-28

### EN · Room for long key names

- **Bug fixes** · The foreign key selectors now occupy separate full-width rows, so long names no longer squeeze the next field.

### IT · Più spazio per i nomi delle chiavi

- **Correzioni** · I selettori delle chiavi esterne ora occupano righe separate a tutta larghezza, lasciando spazio ai nomi lunghi.

### ZH · 长外键名称更易读

- **问题修复** · 外键来源和字段选择器改为各占一行，较长的名称不会再挤压相邻控件。

## [v1.1.0](https://github.com/NyxKy-N/deepDB/releases/tag/v1.1.0) · 2026-10-28

### EN · Foreign keys on entities

- **New features** · Choose a related entity and its primary key in the inspector. The reference appears inside the receiving entity.

### IT · Chiavi esterne nelle entità

- **Novità** · Scegli nell’ispettore un’entità collegata e la sua chiave primaria. Il riferimento appare nell’entità di destinazione.

### ZH · 在实体上查看外键

- **新增功能** · 在属性面板选择关联实体及其主键，即可在引用方实体中看到外键。

## [v1.0.0](https://github.com/NyxKy-N/deepDB/releases/tag/v1.0.0) · 2026-10-28

### EN · Database design in the browser

- **New features** · Draw ER diagrams, model documents, build relational algebra trees and write relational schemas in four editors.
- **Compatibility** · Open the site locally, keep models in your browser and choose English, Italian or Chinese.

### IT · Progettazione di database nel browser

- **Novità** · Disegna diagrammi ER, modella documenti, costruisci alberi di algebra relazionale e scrivi schemi relazionali in quattro editor.
- **Compatibilità** · Apri il sito in locale, salva i modelli nel browser e scegli inglese, italiano o cinese.

### ZH · 浏览器里的数据库设计

- **新增功能** · 四个编辑器分别用于绘制 ER 图、设计文档模型、构建关系代数树和编写关系模式。
- **兼容性** · 可以直接打开本地网页，在浏览器保存模型，并使用英语、意大利语或中文。
