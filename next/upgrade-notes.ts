export const upgradeNotes = {
  "en": [
    {
      "title": "Upgrading your projects",
      "items": [
        "4.0 still reads deepDB/2 projects. Export a backup from Projects before switching devices or removing 3.x. Open a copy in 4.0 and check all four tools, saved versions and any attached database.",
        "On the web, reopen NKDB in the same browser profile at the same address. Changing protocol, domain or port gives the site a different storage area. Use an exported backup to move your work.",
        "On desktop, close the old app before the first launch. If the reader finds a locked profile, close all older instances and retry. Keep the original data until you have verified the import."
      ]
    },
    {
      "title": "How the workspace was rebuilt",
      "items": [
        "Much of the JavaScript that managed editor screens has moved to TypeScript. The four controllers share definitions for commands, data and events. Type checks now catch mismatched arguments during the build.",
        "Vue 3 now renders project cards, tool views, inspectors and menus. KeepAlive retains mounted views when you switch tools, reducing repeated setup and helping preserve your place.",
        "Vite builds the web bundles. The homepage runs separately from the editor runtime, and the router loads tool code on demand. Existing JavaScript still handles parts of the application."
      ]
    },
    {
      "title": "Desktop · Tauri 2 and Rust",
      "items": [
        "The main window has moved from Electron to Tauri 2. Windows uses WebView2 and macOS uses the system WebKit view. A separate Electron reader helps recover older profiles during migration.",
        "Rust manages local files and writes the workspace to SQLite. Related changes are committed together. An outdated window cannot silently replace a newer revision in the same transaction.",
        "Standard and Exam maintain separate app identities and storage. Each looks for its own older NKDB or deepDB profiles. If two workspaces conflict, the importer assigns separate names and identifiers.",
        "After a successful import, the reader skips repeat imports. Transfer later 3.x edits manually and reconnect external storage in your new profile."
      ]
    },
    {
      "title": "Saving, undo and recovery",
      "items": [
        "Rapid edits are grouped into draft writes. Desktop checkpoints wait for the corresponding SQLite commit. If saving fails, export the open project before closing the window.",
        "Large editor undo histories reuse unchanged parts of earlier snapshots, including nested attributes. The live model stays separate so later edits cannot change an older undo step.",
        "Desktop local backups open as separate copies. The latest project snapshot omits version history. For a full backup, close NKDB and preserve the entire app data folder. Local snapshots and SQLite files are unencrypted."
      ]
    },
    {
      "title": "Drawing large diagrams",
      "items": [
        "Canvas draws visible entities, relationships and attribute markers. A spatial index narrows down which shapes to paint and which object is under the pointer. Moving a node reuses the list of connected edges.",
        "Where supported, Web Workers draw connections on OffscreenCanvas and WebGL 2 batches compatible shapes on the GPU. SVG and native controls remain available for export, keyboard input and fallback rendering.",
        "On dense diagrams, zooming below 40% can temporarily hide tiny labels. They return when zooming stops. Late frames from an older model are discarded to prevent connections from jumping back."
      ]
    },
    {
      "title": "designER · Layout and review",
      "items": [
        "Preview six layouts before applying them. Choose Smart, Hierarchy, Horizontal, Vertical, Compact or Radial. Adjust spacing or limit the change to your selection.",
        "Move entities, labels and cardinalities separately. Cancelling a drag restores its starting position. A shared geometric model keeps ISA connections aligned between the canvas and vector export.",
        "Standard includes checks for SQL names, repeated relationships and key types. The impact view flags possible matches by name in other editors for manual review. A matching name alone never triggers a rewrite."
      ]
    },
    {
      "title": "translatER · Tables and keys",
      "items": [
        "The relational editor now has its own local undo and redo history. Rename tables, edit columns and revisit a change without reloading the source diagram.",
        "Press Enter to confirm a table name. In the field input, Enter or a comma completes an entry. Key menus keep primary keys, foreign keys and grouped references together."
      ]
    },
    {
      "title": "noER · Document collections",
      "items": [
        "The rebuilt inspector keeps nested fields, array item types, references, required and unique constraints together. Field actions carry the collection and field IDs so the correct branch is edited.",
        "Press L to switch reference mode. Ctrl or Command with L remains available to the browser. Use Ctrl or Command with Shift and Z to redo a change."
      ]
    },
    {
      "title": "designQT · Query trees",
      "items": [
        "The new controller retains all eleven operators, including joins, grouping and division. Canvas draws ordinary operator cards and connections while editable controls handle expressions.",
        "Use L to lay out and centre the tree. Ctrl or Command with Shift and Z now also redoes an edit. Saved JSON trees can still be reopened."
      ]
    },
    {
      "title": "P2P · Editing together",
      "items": [
        "All four tools share one session. Your teammates can work in different editors while each person controls their own zoom, pan and current selection.",
        "Yjs tracks changes to individual fields and text. For example, when one person renames an entity while another moves it, both changes can be merged. Room undo applies to your own edits.",
        "On large models, supported sessions can send a preview and individual regions first. Ready parts can accept attribute and relationship edits while the rest arrives. Incomplete or stale parts stay protected."
      ]
    },
    {
      "title": "Connections and synchronisation",
      "items": [
        "Missing chunks are requested by transfer ID. When the host changes, pending requests move to the new host. Older clients can fall back to a compatible transfer mode.",
        "Before replacing a synced model, NKDB checks for duplicate IDs, broken references and cycles in ISA hierarchies. Keep a local export before resolving conflicts or leaving a room.",
        "A P2P link alone does not store a project permanently. WebRTC connectivity still depends on network policies and relay availability. Save a copy before the last person disconnects."
      ]
    },
    {
      "title": "Homepage and motion",
      "items": [
        "The homepage uses GSAP and Lenis for scrolling, card transitions and refraction. Continue scrolling at the bottom to enter Projects. The moving P2P cursors on the homepage are a demonstration.",
        "Anime.js helps coordinate workspace transitions, menus, panels and notifications. Automatic motion adapts to slow frames and reduced motion preferences. P2P sessions suspend decorative workspace animations.",
        "English, Italian and Simplified Chinese share the same controls. Keyboard focus, hover feedback and menu positioning have been revised for both small screens and large displays."
      ]
    },
    {
      "title": "Performance in context",
      "items": [
        "In a local Windows Chrome comparison with 3.0.9, a 100-entity chain opened in about 206 ms instead of 311 ms. For 2,500 entities the figures were 0.93 and 6.19 seconds. Each figure is the median of two runs on the same PC.",
        "Dense diagrams take longer. On a separate 4.0 grid test, 95th-percentile load times were 4.14 seconds for 2,500 entities and 6.83 seconds for 5,000. Hardware, connectivity and graph structure affect results.",
        "Some actions can still pause briefly, especially the first graphics load and restoring details after a large drag. Opening designQT took longer in some comparisons. Local collaboration tests cannot predict performance across different networks."
      ]
    }
  ],
  "zh": [
    {
      "title": "升级前，请先保留一份副本",
      "items": [
        "4.0 继续读取 deepDB/2 项目。更换设备或卸载 3.x 前，请先在「项目」中导出备份。在 4.0 打开副本，核对四个工具的内容、历史版本和附带数据库。",
        "网页版请使用原来的浏览器配置和网址。更换协议、域名或端口后，浏览器会使用另一块存储空间。请用导出的备份迁移项目。",
        "桌面版首次启动前请关闭旧版程序。如果提示旧资料被占用，请退出所有旧版实例后重试。确认导入完整前，请保留旧数据。"
      ]
    },
    {
      "title": "工作区重构用了哪些技术",
      "items": [
        "原来管理编辑界面的许多 JavaScript 代码已迁移到 TypeScript。四个控制器共享命令、数据和事件定义，构建时就能发现参数类型不匹配等问题。",
        "项目卡片、工具视图、属性面板和菜单改由 Vue 3 渲染。切换工具时，KeepAlive 会保留已挂载的视图，减少重复初始化，也更容易回到刚才的位置。",
        "Vite 负责打包网页资源。首页与编辑器运行环境分离，路由按需加载工具代码。部分应用逻辑继续使用原有 JavaScript。"
      ]
    },
    {
      "title": "桌面端 · Tauri 2 与 Rust",
      "items": [
        "主窗口从 Electron 迁移到 Tauri 2。Windows 使用 WebView2，macOS 使用系统 WebKit 视图。迁移旧资料时仍会用到独立的 Electron 读取器。",
        "Rust 负责本地文件读写，工作区以 SQLite 为主存储。相关变更在同一事务中提交。写入前会校验版本，防止旧窗口静默覆盖新数据。",
        "标准版与考试版拥有独立的应用标识和数据目录，各自查找对应的旧 NKDB 或 deepDB 资料。工作区冲突时，导入器会分配不同名称和标识，保留两份内容。",
        "导入成功后不会重复迁移。此后若继续在 3.x 编辑，请手动导入更新，并在新配置中重新连接外部存储。"
      ]
    },
    {
      "title": "保存、撤销与恢复",
      "items": [
        "连续输入会合并写入草稿。桌面版会等待对应的 SQLite 事务提交，再确认保存点。如果保存失败，请在关闭窗口前导出当前项目。",
        "大型模型的撤销历史会复用相邻快照中未变的部分，包括嵌套属性。正在编辑的模型与历史快照隔离，后续操作不会改写旧的撤销步骤。",
        "桌面本地备份会作为独立副本打开。每个项目的最新快照不包含版本历史。完整备份时请先关闭 NKDB，再保留整个应用数据目录。本地快照和 SQLite 文件未加密。"
      ]
    },
    {
      "title": "大图渲染引擎",
      "items": [
        "Canvas 绘制视口内的实体、关系和属性标记。空间索引缩小绘制和鼠标命中的搜索范围。移动节点时复用相邻连线列表，减少全图遍历。",
        "浏览器支持时，Web Worker 会在 OffscreenCanvas 中后台绘制连线，WebGL 2 将适合的图形交给 GPU 批量渲染。SVG 和原生控件继续承担导出、键盘输入和兼容渲染。",
        "密集图缩放到 40% 以下时，过小的标签可能暂时隐藏，停止缩放后恢复。来自旧模型的迟到画面会被丢弃，减少连线突然跳回原位的现象。"
      ]
    },
    {
      "title": "designER · 排版与模型审查",
      "items": [
        "自动排版支持预览智能、层级、横向、纵向、紧凑和放射六种方案。可以调整间距，也可以只对当前选区应用。",
        "实体、标签和基数可分别移动。取消拖动时恢复起始位置。ISA 连线在画布与矢量导出中使用同一套几何计算。",
        "标准版可检查 SQL 标识符、重复关系和键类型。影响分析会按名称列出其他工具中可能相关的对象，供手动核对。仅凭同名不会自动改写其他工具的内容。"
      ]
    },
    {
      "title": "translatER · 关系表与键",
      "items": [
        "关系表编辑器现在有独立的本地撤销与重做历史。重命名表、调整字段后，可以直接回退，无需重新载入源 ER 图。",
        "按回车确认表名。在字段输入框中，回车或逗号可完成一项输入。字段菜单集中管理主键、外键和组合引用。"
      ]
    },
    {
      "title": "noER · 文档集合",
      "items": [
        "重构后的属性面板集中管理嵌套字段、数组元素类型、引用、必填和唯一约束。操作同时携带集合与字段标识，定位到正确的层级。",
        "按 L 切换引用模式，Ctrl 或 ⌘ 加 L 仍可使用浏览器地址栏。按 Ctrl 或 ⌘ 加 Shift 和 Z 可重做。"
      ]
    },
    {
      "title": "designQT · 查询树",
      "items": [
        "新控制器保留全部 11 种算子，包括连接、分组和除法。Canvas 绘制常规算子卡片与连线，表达式仍能通过编辑控件输入。",
        "按 L 可重新排版并居中查询树。现在也支持 Ctrl 或 ⌘ 加 Shift 和 Z 重做。已保存的 JSON 查询树仍可打开。"
      ]
    },
    {
      "title": "P2P · 多人编辑",
      "items": [
        "四个工具共用一个协作会话。成员可以分别在不同编辑器中工作，各自控制缩放、平移和当前选区。",
        "Yjs 跟踪字段与文本的增量变化。例如，一人修改实体名称，另一人同时移动实体，两项修改可以合并。房间内的撤销针对自己的编辑。",
        "大图协作可优先传输预览与局部数据。在支持此方式的会话中，已就绪的区域可以提前编辑属性和关系，尚未完整载入或已过期的数据仍受保护。"
      ]
    },
    {
      "title": "连接、重传与同步保护",
      "items": [
        "缺失的分片按传输编号分别请求。房主更换后，待处理请求会转交新房主。旧客户端可以回退到兼容传输模式。",
        "替换同步模型前，NKDB 会检查重复标识、失效引用和 ISA 继承环。处理冲突或退出房间前，建议保留一份本地导出文件。",
        "P2P 分享链接本身不会永久保存项目。WebRTC 连接仍受网络策略与中继可用性影响。最后一人断开前请保存副本。"
      ]
    },
    {
      "title": "首页与工作区动效",
      "items": [
        "首页使用 GSAP 和 Lenis 控制滚动、卡片聚合展开和折射效果。在页尾继续向下滚动即可进入「项目」。首页移动的协作光标仅用于演示。",
        "Anime.js 协调工作区转场、菜单、侧栏和通知动效。自动模式会根据慢帧和系统减少动态效果偏好调整。P2P 会话期间暂停工作区装饰动画。",
        "英语、意大利语和简体中文共用同一套控件。键盘焦点、悬停反馈和菜单定位针对小屏与大屏进行了调整。"
      ]
    },
    {
      "title": "实测速度与使用边界",
      "items": [
        "在同一台 Windows 电脑的 Chrome 中，两轮测试的中位数显示，100 实体链式图的打开时间从 3.0.9 的 311 毫秒缩短至约 206 毫秒，2500 实体从 6.19 秒缩短至约 0.93 秒。",
        "密集图需要更多时间。在另一组 4.0 网格图测试中，2500 和 5000 实体的加载时间 P95 分别为 4.14 秒和 6.83 秒。设备性能、连接条件和图结构都会影响实际体验。",
        "首次初始化图形和大图拖动结束后恢复细节仍可能短暂停顿。部分测试中，designQT 切换耗时有所增加。本机协作测试也无法代表不同网络间的实际表现。"
      ]
    }
  ],
  "it": [
    {
      "title": "Prima di aggiornare",
      "items": [
        "4.0 legge ancora i progetti deepDB/2. Prima di cambiare dispositivo o disinstallare la 3.x, esporta una copia da Progetti. Aprila nella 4.0 e controlla i quattro strumenti, le versioni salvate e l’eventuale database allegato.",
        "Sul web riapri NKDB con lo stesso profilo del browser e allo stesso indirizzo. Cambiando protocollo, dominio o porta, il browser usa un archivio diverso. Per trasferire i progetti usa la copia esportata.",
        "Sul computer chiudi l’app precedente prima del primo avvio. Se il profilo risulta in uso, chiudi tutte le istanze precedenti e riprova. Conserva i dati originali finché non hai verificato l’importazione."
      ]
    },
    {
      "title": "Come è cambiata l’area di lavoro",
      "items": [
        "Gran parte del codice JavaScript che gestiva gli editor è passata a TypeScript. I quattro controller condividono le definizioni di comandi, dati ed eventi. La compilazione rileva anche gli argomenti di tipo errato.",
        "Vue 3 gestisce le schede dei progetti, le viste degli strumenti, i pannelli delle proprietà e i menu. KeepAlive conserva le viste già aperte e riduce il lavoro necessario per tornare allo strumento precedente.",
        "Vite prepara i pacchetti web. La pagina iniziale è separata dagli editor e il router carica il codice degli strumenti quando serve. Alcune parti dell’applicazione continuano a usare JavaScript."
      ]
    },
    {
      "title": "Desktop · Tauri 2 e Rust",
      "items": [
        "La finestra principale passa da Electron a Tauri 2. Windows usa WebView2 e macOS la vista WebKit di sistema. Un lettore Electron separato recupera i dati dei profili precedenti durante la migrazione.",
        "Rust gestisce i file locali e salva l’area di lavoro in SQLite. Le modifiche correlate vengono confermate insieme. Il controllo della revisione impedisce a una finestra rimasta indietro di sovrascrivere dati più recenti senza avviso.",
        "Standard ed Exam hanno identificativi e archivi separati. Ciascuna cerca i propri profili NKDB o deepDB precedenti. In caso di conflitto, le aree di lavoro vengono conservate con nomi e identificativi distinti.",
        "Dopo un’importazione riuscita, il lettore evita di ripeterla. Trasferisci manualmente le modifiche successive della 3.x e riconnetti gli archivi esterni nel nuovo profilo."
      ]
    },
    {
      "title": "Salvataggio, annullamento e ripristino",
      "items": [
        "Le modifiche ravvicinate vengono raggruppate nella bozza. Sul desktop i punti di ripristino attendono la conferma di SQLite. Se il salvataggio fallisce, esporta il progetto aperto prima di chiudere la finestra.",
        "La cronologia di annullamento dei modelli grandi riutilizza le parti invariate, inclusi gli attributi annidati. Il modello in modifica resta separato dalle copie salvate, così i cambiamenti successivi non alterano i passaggi precedenti.",
        "Sul desktop i backup locali si aprono come copie separate. L’ultima copia del progetto non include la cronologia. Per un backup completo chiudi NKDB e conserva l’intera cartella dei dati. Le copie locali e i file SQLite non sono cifrati."
      ]
    },
    {
      "title": "Disegno dei diagrammi grandi",
      "items": [
        "Canvas disegna le entità, le associazioni e gli attributi visibili. Un indice spaziale restringe la ricerca degli elementi da disegnare o selezionare. Spostando un nodo si riutilizza l’elenco dei collegamenti adiacenti.",
        "Dove disponibili, i Web Worker tracciano i collegamenti su OffscreenCanvas e WebGL 2 raggruppa le forme compatibili per la GPU. SVG e controlli nativi restano disponibili per esportazione, tastiera e disegno alternativo.",
        "Nei diagrammi densi, sotto il 40% di zoom le etichette più piccole possono sparire durante il movimento. Tornano quando lo zoom si ferma. I fotogrammi tardivi del vecchio modello vengono scartati per evitare salti dei collegamenti."
      ]
    },
    {
      "title": "designER · Disposizione e verifica",
      "items": [
        "Prova sei disposizioni in anteprima. Scegli tra Intelligente, Gerarchica, Orizzontale, Verticale, Compatta e Radiale. Regola la spaziatura o limita l’intervento alla selezione.",
        "Sposta separatamente entità, etichette e cardinalità. Annullando un trascinamento ripristini la posizione iniziale. Il disegno e l’esportazione vettoriale usano la stessa geometria per i collegamenti ISA.",
        "La versione Standard controlla identificatori SQL, associazioni ripetute e tipi delle chiavi. L’analisi dell’impatto segnala possibili corrispondenze per nome negli altri editor. I nomi uguali non avviano modifiche automatiche."
      ]
    },
    {
      "title": "translatER · Tabelle e chiavi",
      "items": [
        "L’editor relazionale dispone di una cronologia locale per annullare e ripetere le modifiche. Puoi rinominare tabelle e modificare colonne senza ricaricare il diagramma per tornare indietro.",
        "Conferma il nome della tabella con Invio. Nell’inserimento dei campi, Invio o una virgola completano la voce. Dal menu del campo puoi gestire chiavi primarie, esterne e riferimenti raggruppati."
      ]
    },
    {
      "title": "noER · Raccolte di documenti",
      "items": [
        "Il nuovo pannello riunisce campi annidati, tipi degli elementi degli array, riferimenti e vincoli di obbligatorietà e unicità. Gli identificativi di raccolta e campo indirizzano la modifica al ramo corretto.",
        "Premi L per cambiare la modalità dei riferimenti. Ctrl o ⌘ con L resta disponibile per la barra degli indirizzi. Usa Ctrl o ⌘ con Maiusc e Z per ripetere una modifica."
      ]
    },
    {
      "title": "designQT · Alberi delle interrogazioni",
      "items": [
        "Il nuovo controller conserva tutti gli undici operatori, inclusi join, raggruppamento e divisione. Canvas disegna schede e collegamenti, mentre i controlli modificabili gestiscono le espressioni.",
        "Usa L per ridisporre e centrare l’albero. Anche Ctrl o ⌘ con Maiusc e Z ripete una modifica. Puoi continuare ad aprire gli alberi salvati in JSON."
      ]
    },
    {
      "title": "P2P · Modifiche condivise",
      "items": [
        "I quattro strumenti condividono una sessione. Ogni partecipante può lavorare in un editor diverso e controllare il proprio zoom, la vista e la selezione.",
        "Yjs registra le variazioni di singoli campi e testi. Se una persona rinomina un’entità mentre un’altra la sposta, le due modifiche possono essere unite. Nella stanza annulli le tue modifiche.",
        "Per i modelli grandi, le sessioni compatibili possono inviare prima un’anteprima e singole aree. Nelle parti pronte puoi modificare attributi e associazioni mentre arrivano gli altri dati. Le parti incomplete o superate restano protette."
      ]
    },
    {
      "title": "Connessioni e sincronizzazione",
      "items": [
        "I blocchi mancanti vengono richiesti per identificativo di trasferimento. Al cambio di host le richieste in sospeso passano al nuovo host. I client precedenti possono usare una modalità compatibile.",
        "Prima di sostituire un modello sincronizzato, NKDB controlla identificativi duplicati, riferimenti non validi e cicli ISA. Esporta una copia locale prima di risolvere conflitti o lasciare la stanza.",
        "Un link P2P da solo non conserva il progetto in modo permanente. WebRTC dipende dalle regole della rete e dai servizi di inoltro disponibili. Salva una copia prima che esca l’ultimo partecipante."
      ]
    },
    {
      "title": "Pagina iniziale e animazioni",
      "items": [
        "La pagina iniziale usa GSAP e Lenis per lo scorrimento, il movimento delle schede e la rifrazione. Continua a scorrere in fondo per entrare in Progetti. I cursori P2P della pagina iniziale sono dimostrativi.",
        "Anime.js coordina le transizioni dell’area di lavoro, i menu, i pannelli e le notifiche. La modalità automatica si adatta ai rallentamenti e alle preferenze di movimento ridotto. Le sessioni P2P sospendono le animazioni decorative.",
        "Inglese, italiano e cinese semplificato utilizzano gli stessi controlli. Evidenziazione del focus, risposta al puntatore e posizione dei menu sono state riviste per schermi piccoli e grandi."
      ]
    },
    {
      "title": "Prestazioni e limiti",
      "items": [
        "Su uno stesso PC Windows con Chrome, l’apertura di una catena di 100 entità è passata da 311 ms nella 3.0.9 a circa 206 ms. Con 2500 entità è passata da 6,19 a 0,93 secondi. I valori sono le mediane di due prove per versione.",
        "I diagrammi densi richiedono più tempo. In un test separato della 4.0 su griglia, il 95º percentile del caricamento è stato di 4,14 secondi per 2500 entità e 6,83 per 5000. Hardware, connessione e struttura del diagramma influiscono sui risultati.",
        "Possono ancora verificarsi brevi pause al primo caricamento grafico o al ripristino dei dettagli dopo un trascinamento. In alcune prove l’apertura di designQT è stata più lenta. I test locali di collaborazione non prevedono le prestazioni tra reti diverse."
      ]
    }
  ]
}
