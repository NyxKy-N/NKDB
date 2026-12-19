window.NKOfflineHistory = {
  "categories": {
    "new": [
      "New features",
      "Novità",
      "新增功能"
    ],
    "improvement": [
      "Improvements",
      "Miglioramenti",
      "功能改进"
    ],
    "ui": [
      "UI & UX",
      "Interfaccia e usabilità",
      "界面与交互"
    ],
    "fix": [
      "Bug fixes",
      "Correzioni",
      "问题修复"
    ],
    "performance": [
      "Performance",
      "Prestazioni",
      "性能优化"
    ],
    "collaboration": [
      "Collaboration",
      "Collaborazione",
      "多人协作"
    ],
    "compatibility": [
      "Compatibility",
      "Compatibilità",
      "兼容性"
    ],
    "security": [
      "Security",
      "Sicurezza",
      "安全改进"
    ],
    "breaking": [
      "Breaking changes",
      "Modifiche incompatibili",
      "不兼容变更"
    ],
    "removed": [
      "Removed",
      "Funzioni rimosse",
      "已移除功能"
    ]
  },
  "releases": [
    {
      "version": "3.0.9",
      "date": "2026-12-19",
      "title": "Automatic version sync and cleanup",
      "changes": [
        {
          "category": "improvement",
          "text": "New checkpoints sync automatically on linked workspaces. Check usage and remove local or shared versions separately."
        },
        {
          "category": "ui",
          "text": "Large ER diagrams reuse node and key lookups and avoid repeated attribute layout calculations."
        }
      ],
      "translations": {
        "it": {
          "title": "Sincronizzazione e pulizia delle versioni",
          "changes": [
            "I nuovi salvataggi si sincronizzano automaticamente nei workspace collegati. Controlla lo spazio e rimuovi separatamente le versioni locali o condivise.",
            "I diagrammi ER grandi riutilizzano gli indici di nodi e chiavi e riducono i calcoli di disposizione degli attributi."
          ]
        },
        "zh": {
          "title": "版本自动同步与空间清理",
          "changes": [
            "已连接的工作区自动同步新版本，可查看空间用量，分别清理本地和共享版本。",
            "大型 ER 图复用节点和键索引，减少重复的属性布局计算。"
          ]
        }
      }
    },
    {
      "version": "3.0.8",
      "date": "2026-12-19",
      "title": "On-demand version sharing",
      "changes": [
        {
          "category": "improvement",
          "text": "Share selected checkpoints on a linked workspace. Browse the remote index and restore a version as a separate project."
        },
        {
          "category": "ui",
          "text": "Reuse unchanged ER nodes, load canvas tools when needed and remove obsolete editor styles."
        }
      ],
      "translations": {
        "it": {
          "title": "Versioni condivise su richiesta",
          "changes": [
            "Condividi i salvataggi scelti del workspace collegato. Consulta l’indice remoto e ripristina una versione come progetto separato.",
            "Riutilizzo dei nodi ER invariati, caricamento degli strumenti su richiesta e rimozione degli stili obsoleti."
          ]
        },
        "zh": {
          "title": "跨设备按需共享历史版本",
          "changes": [
            "可在已连接的工作区共享指定版本。浏览远程目录，按需下载并恢复为独立项目。",
            "复用未变化的 ER 节点，按需加载画布工具，清理废弃样式。"
          ]
        }
      }
    },
    {
      "version": "3.0.7",
      "date": "2026-12-19",
      "title": "Reliable saves and lighter sync",
      "changes": [
        {
          "category": "improvement",
          "text": "Sync checks draft writes, sends only the current workspace and preserves concurrent insert positions. Export a full backup to include local history."
        },
        {
          "category": "ui",
          "text": "Switch between cards and a list, check ER integrity and review individual conflicting values."
        }
      ],
      "translations": {
        "it": {
          "title": "Salvataggi affidabili e sincronizzazione leggera",
          "changes": [
            "La sincronizzazione verifica le bozze, invia solo il workspace attuale e conserva le posizioni degli inserimenti simultanei. Esporta un backup completo per includere la cronologia locale.",
            "Passa dalle schede alla lista, verifica il modello ER e scegli i singoli valori in conflitto."
          ]
        },
        "zh": {
          "title": "保存可靠性与轻量同步",
          "changes": [
            "同步前检查草稿写入，仅发送当前工作区，保留并发插入的位置。完整备份可包含本地历史。",
            "支持项目卡片和列表切换、ER 完整性检查和字段冲突选择。"
          ]
        }
      }
    },
    {
      "version": "3.0.6",
      "date": "2026-12-18",
      "title": "Interactive home page",
      "changes": [
        {
          "category": "ui",
          "text": "Explore four tool previews using the progress bar, touch or arrow keys. Layered scrolling and the logo entrance respect reduced motion."
        },
        {
          "category": "improvement",
          "text": "The DB highlight keeps its full outline. Draggable NKDB keys return to their positions and stay clear of footer links."
        }
      ],
      "translations": {
        "it": {
          "title": "Homepage interattiva",
          "changes": [
            "Esplora i quattro strumenti con la barra di avanzamento, il tocco o i tasti freccia. Scorrimento e logo rispettano la riduzione del movimento.",
            "La luce sulle lettere DB non taglia il bordo. I tasti NKDB tornano in posizione dopo il trascinamento senza coprire i link."
          ]
        },
        "zh": {
          "title": "首页交互与动效优化",
          "changes": [
            "进度条支持点击、触控和方向键切换四个工具预览。分层滚动和字标入场尊重减少动效设置。",
            "修复 DB 悬停时边缘裁切。底部 NKDB 键帽拖动后自动回位，并为页脚链接留出空间。"
          ]
        }
      }
    },
    {
      "version": "3.0.5",
      "date": "2026-12-18",
      "title": "Private workspace sync",
      "changes": [
        {
          "category": "new",
          "text": "Connect an isolated workspace or create one on the private server. Edits sync both ways with session-only authorization."
        },
        {
          "category": "improvement",
          "text": "Merge independent edits, review conflicts and retry offline changes. Find the new How to use guide in Settings."
        }
      ],
      "translations": {
        "it": {
          "title": "Sincronizzazione del workspace privato",
          "changes": [
            "Collega un workspace separato o creane uno sul server privato. Sincronizzazione bidirezionale con autorizzazione di sessione.",
            "Le modifiche indipendenti si uniscono, i conflitti si possono confrontare e la sincronizzazione riprende al ritorno della rete. Nuova guida nelle impostazioni."
          ]
        },
        "zh": {
          "title": "私人服务器双向同步",
          "changes": [
            "连接独立工作区或在私人服务器新建工作区。双向自动同步，授权仅保留在当前会话。",
            "自动合并独立修改、对比冲突版本、联网后重试。设置中新增使用指南。"
          ]
        }
      }
    },
    {
      "version": "3.0.4",
      "date": "2026-12-17",
      "title": "Cloud merge and project recovery",
      "changes": [
        {
          "category": "new",
          "text": "WebDAV merges independent changes against a common version. Inspect pending edits and sync status from the toolbar."
        },
        {
          "category": "improvement",
          "text": "Review movement in ER comparisons. Restore trashed projects or remove them permanently after 30 days. Windows downloads full installers."
        }
      ],
      "translations": {
        "it": {
          "title": "Sincronizzazione e recupero",
          "changes": [
            "WebDAV unisce le modifiche indipendenti rispetto alla versione comune. Controlla stato e modifiche in attesa dalla barra.",
            "Confronta gli spostamenti ER. Ripristina i progetti o eliminali definitivamente dopo 30 giorni. Windows scarica il pacchetto completo."
          ]
        },
        "zh": {
          "title": "云端合并与项目恢复",
          "changes": [
            "WebDAV 根据共同版本合并独立修改，在工具栏查看待上传修改和同步状态。",
            "版本比较显示 ER 节点移动。回收站支持恢复，满 30 天可永久删除。Windows 更新使用完整安装包。"
          ]
        }
      }
    },
    {
      "version": "3.0.3",
      "date": "2026-12-17",
      "title": "Two-way cloud sync, macOS and shared history",
      "changes": [
        {
          "category": "new",
          "text": "Compare ER versions visually. Sync project edits in both directions with WebDAV and pause on conflicts. Secure browser profiles can remember encrypted authorization."
        },
        {
          "category": "collaboration",
          "text": "Save and restore all four tools together. Review room activity and delegate editor disconnection to admins."
        },
        {
          "category": "improvement",
          "text": "Add a title, school and contents to reports. Export Word documents with diagrams and page numbers."
        },
        {
          "category": "ui",
          "text": "Switch project tabs, find ER objects with Ctrl+K and install the app from Projects. New nodes look for free space."
        },
        {
          "category": "new",
          "text": "One macOS Universal ZIP includes Standard, Exam, a shared DMG and three installation guides. Both apps use ad-hoc signatures without Apple notarization."
        }
      ],
      "translations": {
        "it": {
          "title": "Cloud bidirezionale, macOS e cronologia condivisa",
          "changes": [
            "Confronta le versioni ER sul diagramma. Sincronizza il progetto in entrambe le direzioni con WebDAV. In caso di conflitto la sincronizzazione si ferma. I profili sicuri possono ricordare l’accesso cifrato.",
            "Salva e ripristina insieme i quattro strumenti. Consulta le attività e delega agli amministratori la disconnessione degli editor.",
            "Personalizza titolo e scuola. Esporta la relazione Word con indice, diagramma e numeri di pagina.",
            "Cambia scheda, cerca elementi ER con Ctrl+K e installa da Progetti. I nuovi nodi cercano spazio libero.",
            "Un solo ZIP macOS Universal contiene Standard, Exam, un DMG comune e tre guide. Firma ad hoc senza autenticazione notarile Apple."
          ]
        },
        "zh": {
          "title": "双向云同步、macOS 与共享历史",
          "changes": [
            "图形对比 ER 版本。WebDAV 支持双向同步，冲突时暂停，可在安全的浏览器环境中加密保存授权。",
            "共享四工具版本，房主可恢复并回退。查看会话动态，委派管理员断开编辑者。",
            "自定义报告标题和学校信息，导出包含目录、ER 图和页码的 Word 文档。",
            "支持项目标签切换、Ctrl+K 查找 ER 元素和项目页安装入口。新增节点优先放在空位。",
            "macOS Universal 压缩包含标准版、考试版、共用 DMG 和三语手册。两个应用采用临时签名，未经 Apple 公证。"
          ]
        }
      }
    },
    {
      "version": "3.0.2",
      "date": "2026-12-17",
      "title": "Project history and save notifications",
      "changes": [
        {
          "category": "improvement",
          "text": "Compare manual saves on each project card and restore in place with a recovery point."
        },
        {
          "category": "collaboration",
          "text": "Set your name when creating a room. Participants receive a local save notification with the initiator’s name."
        },
        {
          "category": "new",
          "text": "WebDAV accepts HTTP after a cleartext warning. Prefer HTTPS. Replace cloud files with strong ETag checks."
        }
      ],
      "translations": {
        "it": {
          "title": "Cronologia progetti e notifiche di salvataggio",
          "changes": [
            "Confronta i salvataggi dalla scheda del progetto e ripristina sul posto con un punto di recupero.",
            "Scegli il nome alla creazione della stanza. Ogni partecipante riceve una notifica locale con il nome di chi ha avviato il salvataggio.",
            "WebDAV accetta HTTP dopo un avviso sulla trasmissione in chiaro. Preferisci HTTPS. Sostituisci file cloud con controllo ETag forte."
          ]
        },
        "zh": {
          "title": "项目历史与保存提示",
          "changes": [
            "展开项目卡片可对比手动保存记录，原位恢复前保留恢复点。",
            "创建房间时可设置昵称。成员收到包含发起人昵称的本机保存提示。",
            "WebDAV 支持确认明文风险后使用 HTTP，推荐 HTTPS。替换云端文件时校验强 ETag。"
          ]
        }
      }
    },
    {
      "version": "3.0.1",
      "date": "2026-12-17",
      "title": "ER reports and shared saves",
      "changes": [
        {
          "category": "new",
          "text": "Import ER diagrams from Projects or Report into a separate project. Export reports with relationship roles and cardinalities as HTML or print to PDF."
        },
        {
          "category": "collaboration",
          "text": "Set a display name when joining. Save for everyone shows how many online participants confirmed encrypted local storage."
        },
        {
          "category": "fix",
          "text": "Fixed collaborator outlines, relationship endpoints and missing first notes. Reduced edit batching delays."
        },
        {
          "category": "improvement",
          "text": "Get a reminder before leaving modified work. Accept a website update to save first, or defer it."
        },
        {
          "category": "ui",
          "text": "Updated responsive layouts, navigation, keyboard focus and the N&K icon."
        },
        {
          "category": "new",
          "text": "Docker Private Server supports optional server-side WebDAV. Export existing projects before changing storage."
        }
      ],
      "translations": {
        "it": {
          "title": "Relazioni ER e salvataggi condivisi",
          "changes": [
            "Importa un diagramma ER da Progetti o Relazione in un nuovo progetto. Esporta la relazione con ruoli e cardinalità in HTML o stampa in PDF.",
            "Scegli il nome entrando nella stanza. Salva per tutti mostra quante persone online hanno confermato il salvataggio locale cifrato.",
            "Corretti i contorni delle selezioni, le estremità delle linee e la sincronizzazione della prima nota. Ridotta la latenza delle modifiche.",
            "Ricevi un avviso prima di uscire con modifiche. Salva e aggiorna il sito oppure rimanda.",
            "Aggiornati layout adattivi, navigazione, focus da tastiera e icona N&K.",
            "Il server privato Docker supporta WebDAV lato server. Esporta i progetti prima di cambiare archivio."
          ]
        },
        "zh": {
          "title": "ER 报告与协作保存",
          "changes": [
            "从项目中心或报告页导入 ER 图，独立生成含角色与基数的报告，支持 HTML 导出和打印为 PDF。",
            "加入时设置昵称。全员保存会显示已确认写入本机加密快照的在线人数。",
            "修复协作选框错位、关系连线间隙和首条便签漏同步，缩短编辑等待时间。",
            "关闭前提醒未手动保存的编辑。网站发现新版本时可先保存再更新，或稍后处理。",
            "优化屏幕适配、导航、键盘焦点与 N&K 图标。",
            "Docker 私人服务器可配置服务端 WebDAV，切换存储前请先导出项目。"
          ]
        }
      }
    },
    {
      "version": "3.0.0",
      "date": "2026-12-16",
      "title": "NKDB, project recovery and canvas navigation",
      "changes": [
        {
          "category": "new",
          "text": "Create a checked backup in Settings with an optional password. Projects can also upload a plain JSON copy to a trusted HTTPS WebDAV server."
        },
        {
          "category": "ui",
          "text": "The NK.DB homepage uses purple accents. Use the minimap to navigate large diagrams."
        },
        {
          "category": "compatibility",
          "text": "Export existing projects before upgrading. Windows x64 Standard and Exam use separate profiles. Docker users can keep the existing data volume."
        }
      ],
      "translations": {
        "it": {
          "title": "NKDB, recupero dei progetti e navigazione sulla tela",
          "changes": [
            "Crea un backup verificato nelle impostazioni con una password facoltativa. Da Progetti puoi caricare una copia JSON in chiaro su un server WebDAV HTTPS fidato.",
            "La pagina iniziale NK.DB usa il viola. Usa la minimappa per navigare nei diagrammi estesi.",
            "Esporta i progetti prima di aggiornare. Standard ed Exam per Windows x64 usano profili separati. Con Docker puoi mantenere il volume dei dati esistente."
          ]
        },
        "zh": {
          "title": "NKDB、项目恢复与画布导航",
          "changes": [
            "在设置中创建经过校验的备份，可选密码保护。项目页也可向可信的 HTTPS WebDAV 服务器上传明文 JSON 副本。",
            "首页改用 NK.DB 字标和紫色强调色。可通过缩略图在大型模型中定位。",
            "升级前请先导出项目。Windows x64 标准版与考试版使用独立配置。Docker 可沿用原有数据卷。"
          ]
        }
      }
    },
    {
      "version": "2.3.7",
      "date": "2026-12-16",
      "title": "Release history and draft recovery",
      "changes": [
        {
          "category": "new",
          "text": "Open About to search offline release history by version, year or category and share a link to a specific release."
        },
        {
          "category": "fix",
          "text": "Conflicting edits from stale tabs are saved in a recovery project. Concurrent snapshots now use atomic writes."
        },
        {
          "category": "fix",
          "text": "Improved offline reloads, project import errors and fast page switches."
        },
        {
          "category": "compatibility",
          "text": "Windows x64 Standard and Clean are distributed as installers. Export projects before switching editions."
        }
      ],
      "translations": {
        "it": {
          "title": "Cronologia delle versioni e recupero delle bozze",
          "changes": [
            "Da Informazioni puoi cercare le versioni anche offline per numero, anno o categoria e condividere il link a una versione.",
            "Le modifiche in conflitto tra schede vengono salvate in un progetto di recupero. Il salvataggio delle versioni è ora atomico.",
            "Migliorati il ricaricamento offline, gli errori di importazione e i passaggi rapidi tra pagine.",
            "Le edizioni Standard e Clean per Windows x64 sono disponibili come programmi di installazione. Esporta i progetti prima di cambiare edizione."
          ]
        },
        "zh": {
          "title": "版本历史与草稿恢复",
          "changes": [
            "从关于页面打开离线更新日志，可按版本、年份或类别查找，并分享指定版本链接。",
            "其他标签页已更新草稿时，冲突编辑会另存为恢复项目。每次保存历史快照使用独立事务，避免并发写入丢失记录。",
            "改善离线刷新、项目导入错误提示和快速切换页面时的稳定性。",
            "Windows x64 标准版与纯净版均提供安装程序。切换版本前请先导出项目。"
          ]
        }
      }
    },
    {
      "version": "2.3.6",
      "date": "2026-12-16",
      "title": "Concurrent editing and a simpler workspace",
      "changes": [
        {
          "category": "collaboration",
          "text": "Edits to distinct fields merge independently. Moving an entity and renaming it at the same time preserves both changes. Undo targets your own edits."
        },
        {
          "category": "breaking",
          "text": "Export a copy before upgrading. All participants need to upgrade and start a new room because older invitations are incompatible."
        },
        {
          "category": "ui",
          "text": "Projects and Report remain in the workspace. Display, nickname, shortcuts and the glossary are now together in Settings. Light, dark and high contrast themes share consistent controls."
        },
        {
          "category": "removed",
          "text": "SQL Lab, NormalizER, Document Lab, Practice and Model Lab have left the workspace. Existing project data is retained."
        },
        {
          "category": "compatibility",
          "text": "Windows x64 offers Standard and Clean editions, each with separate local storage. Export and import a project to transfer it between editions. A Linux AMD64 Docker image is also available."
        }
      ],
      "translations": {
        "it": {
          "title": "Modifiche simultanee e spazio di lavoro semplificato",
          "changes": [
            "Le modifiche a campi distinti si uniscono separatamente. Se un partecipante sposta un’entità e un altro la rinomina, entrambe le modifiche restano. Annulla agisce sulle tue modifiche.",
            "Esporta una copia prima di aggiornare. Tutti i partecipanti devono aggiornare e creare una nuova stanza perché gli inviti precedenti non sono compatibili.",
            "Progetti e Relazione restano nello spazio di lavoro. Aspetto, nome utente, scorciatoie e glossario sono nelle impostazioni. I temi chiaro, scuro e ad alto contrasto condividono controlli coerenti.",
            "SQL Lab, NormalizER, Document Lab, Esercizi e Model Lab sono stati rimossi dallo spazio di lavoro. I dati dei progetti esistenti sono conservati.",
            "Su Windows x64 le edizioni Standard e Clean hanno archivi locali separati. Esporta e importa il progetto per trasferirlo tra edizioni. È disponibile anche un’immagine Docker Linux AMD64."
          ]
        },
        "zh": {
          "title": "并发编辑与精简工作区",
          "changes": [
            "按字段合并修改。一个人移动实体、另一个人同时改名时，两项修改都能保留。撤销针对自己的编辑。",
            "升级前先导出项目副本。旧邀请不兼容，所有成员升级后需新建协作房间。",
            "工作区保留项目和报告，显示、昵称、快捷键和术语表移到设置中。浅色、深色和高对比度主题使用统一控件。",
            "工作区移除 SQL Lab、NormalizER、Document Lab、练习和 Model Lab，已有项目数据保留。",
            "Windows x64 提供标准版和纯净版，分别使用独立存储。跨版本迁移请先导出再导入。另提供 Linux AMD64 Docker 镜像。"
          ]
        }
      }
    },
    {
      "version": "2.3.4",
      "date": "2026-12-16",
      "title": "Four editors in one room",
      "changes": [
        {
          "category": "collaboration",
          "text": "One invitation covers designER, translatER, noER and designQT. Members can work in different tools without following each other’s page changes."
        },
        {
          "category": "improvement",
          "text": "The ER source stays up to date in translatER while manually edited tables remain separate."
        }
      ],
      "translations": {
        "it": {
          "title": "Quattro editor in una stanza",
          "changes": [
            "Un solo invito comprende designER, translatER, noER e designQT. I partecipanti possono lavorare in strumenti diversi e cambiare pagina indipendentemente.",
            "Il modello ER di origine si aggiorna in translatER mantenendo separate le tabelle modificate a mano."
          ]
        },
        "zh": {
          "title": "一个房间共享四个编辑器",
          "changes": [
            "一条邀请链接可共享四个编辑器。每个成员可以独立切换页面，同时编辑不同工具中的内容。",
            "translatER 可查看更新后的 ER 来源，手工编辑的表格独立保留。"
          ]
        }
      }
    },
    {
      "version": "2.3.3",
      "date": "2026-12-15",
      "title": "Stable sidebar and grouped tools",
      "changes": [
        {
          "category": "fix",
          "text": "The Projects sidebar scrolls independently and keeps its height when the page content changes."
        },
        {
          "category": "ui",
          "text": "Canvas commands are grouped by editing, layout, view and export, with selection hints and clearer PNG options."
        }
      ],
      "translations": {
        "it": {
          "title": "Barra laterale stabile e strumenti raggruppati",
          "changes": [
            "La barra laterale dei progetti scorre autonomamente e mantiene l’altezza quando cambia il contenuto.",
            "I comandi della tela sono divisi in modifica, disposizione, vista ed esportazione, con suggerimenti sulla selezione e opzioni PNG più chiare."
          ]
        },
        "zh": {
          "title": "固定侧栏与画布工具分组",
          "changes": [
            "项目侧栏可独立滚动，切换内容长短不同的页面时保持高度稳定。",
            "画布工具按编辑、布局、视图、导出分组，增加选择提示并简化 PNG 选项。"
          ]
        }
      }
    },
    {
      "version": "2.3.2",
      "date": "2026-12-15",
      "title": "Consistent colours across tools",
      "changes": [
        {
          "category": "ui",
          "text": "Project pages, editor controls and the minimap now follow the same palette when you switch tools."
        }
      ],
      "translations": {
        "it": {
          "title": "Colori coerenti tra gli strumenti",
          "changes": [
            "Pagine dei progetti, comandi degli editor e minimappa mantengono la stessa tavolozza quando cambi strumento."
          ]
        },
        "zh": {
          "title": "统一工作区配色",
          "changes": [
            "项目页、编辑器控件和缩略图采用同一套配色，切换工具时颜色更连贯。"
          ]
        }
      }
    },
    {
      "version": "2.3.1",
      "date": "2026-12-15",
      "title": "Sharper text and clearer feedback",
      "changes": [
        {
          "category": "fix",
          "text": "SQL Lab aligned highlighted text with the input area to keep queries sharp while typing."
        },
        {
          "category": "ui",
          "text": "Simpler project controls and revised labels in all three languages make actions easier to identify on smaller screens."
        }
      ],
      "translations": {
        "it": {
          "title": "Testo nitido e indicazioni più chiare",
          "changes": [
            "SQL Lab ha allineato il testo evidenziato all’area di immissione per mantenere nitide le query durante la digitazione.",
            "Comandi dei progetti più semplici ed etichette riviste nelle tre lingue facilitano l’uso sugli schermi piccoli."
          ]
        },
        "zh": {
          "title": "文字清晰度与操作反馈",
          "changes": [
            "修正 SQL Lab 高亮层与输入区的对齐，解决输入查询时文字发虚的问题。",
            "精简项目操作并调整三种语言的标签，让小屏幕上的操作更易辨认。"
          ]
        }
      }
    },
    {
      "version": "2.3.0",
      "date": "2026-12-15",
      "title": "Project workspace and shared cursors",
      "changes": [
        {
          "category": "new",
          "text": "Manage projects and saved versions in one place. This release also introduced SQL, normalisation, document and practice tools alongside reports."
        },
        {
          "category": "collaboration",
          "text": "See other editors’ cursors, share a read-only preview or configure encrypted room backups on a private Docker server."
        }
      ],
      "translations": {
        "it": {
          "title": "Progetti e cursori condivisi",
          "changes": [
            "Gestisci progetti e versioni salvate in un unico spazio. Questa versione ha introdotto strumenti SQL, di normalizzazione, per documenti ed esercizi, oltre alle relazioni.",
            "Visualizza i cursori degli altri partecipanti, condividi un’anteprima in sola lettura o configura backup cifrati su un server Docker privato."
          ]
        },
        "zh": {
          "title": "项目工作区与协作光标",
          "changes": [
            "集中管理项目和已保存版本。这一版还引入了 SQL、规范化、文档、练习和报告工具。",
            "可以查看其他成员的光标、分享只读预览，或在私人 Docker 服务器配置加密房间备份。"
          ]
        }
      }
    },
    {
      "version": "1.5.27",
      "date": "2026-12-15",
      "title": "Host handover",
      "changes": [
        {
          "category": "collaboration",
          "text": "If the host leaves, another connected editor takes over. Reopen the original invitation to retrieve the latest shared diagram from the active room."
        }
      ],
      "translations": {
        "it": {
          "title": "Passaggio del ruolo di organizzatore",
          "changes": [
            "Se l’organizzatore esce, un altro partecipante connesso subentra. Riapri l’invito originale per ricevere il diagramma aggiornato dalla stanza attiva."
          ]
        },
        "zh": {
          "title": "房主交接",
          "changes": [
            "房主离开后，由仍在线的编辑者接管。原房主可重新打开邀请，从活跃房间获取最新图。"
          ]
        }
      }
    },
    {
      "version": "1.5.26",
      "date": "2026-12-15",
      "title": "Edit an ER diagram together",
      "changes": [
        {
          "category": "collaboration",
          "text": "Invite others to edit in designER while the host stays connected. A relay provides another path when a direct connection fails."
        },
        {
          "category": "security",
          "text": "Messages sent through the fallback relay are encrypted. Anyone with an edit link can change the diagram, so share it only with trusted people."
        },
        {
          "category": "compatibility",
          "text": "A downloadable Docker image lets you host the web app on your own server."
        }
      ],
      "translations": {
        "it": {
          "title": "Modifica condivisa del diagramma ER",
          "changes": [
            "Invita altri utenti a modificare il modello in designER mentre l’organizzatore è connesso. Se la connessione diretta fallisce è disponibile un relay.",
            "I messaggi inviati tramite il relay sono cifrati. Chi ha il link di modifica può intervenire sul diagramma, quindi condividilo solo con persone fidate.",
            "Un’immagine Docker scaricabile consente di ospitare l’applicazione sul proprio server."
          ]
        },
        "zh": {
          "title": "多人共同编辑 ER 图",
          "changes": [
            "房主在线时可邀请其他人一起编辑 designER，直连失败时可尝试中继。",
            "通过备用中继发送的消息会加密。持有编辑链接的人都能修改图，请只分享给可信成员。",
            "新增可下载的 Docker 镜像，方便在自己的服务器上部署网页。"
          ]
        }
      }
    },
    {
      "version": "1.5.25",
      "date": "2026-12-15",
      "title": "Live ER previews",
      "changes": [
        {
          "category": "collaboration",
          "text": "Share a read-only link to a live ER diagram while the sharing page remains open."
        },
        {
          "category": "fix",
          "text": "Clicking outside a name field saves the rename. Subattributes have independent cardinalities and adding an attribute disturbs fewer existing positions."
        }
      ],
      "translations": {
        "it": {
          "title": "Anteprima ER in tempo reale",
          "changes": [
            "Condividi un collegamento in sola lettura al diagramma ER in tempo reale finché la pagina rimane aperta.",
            "Un clic fuori dal campo salva il nuovo nome. I sottoattributi hanno cardinalità proprie e l’aggiunta di attributi sposta meno elementi."
          ]
        },
        "zh": {
          "title": "实时预览 ER 图",
          "changes": [
            "分享页面保持打开时，其他人可通过只读链接实时查看 ER 图。",
            "点击空白处也会保存新名称。子属性可单独设置基数，新增属性对原有布局的影响更小。"
          ]
        }
      }
    },
    {
      "version": "1.5.24",
      "date": "2026-11-30",
      "title": "Foreign key prefixes",
      "changes": [
        {
          "category": "fix",
          "text": "Uppercase entity names such as PAZIENTE now produce consistent lowercase foreign key prefixes in relational schemas."
        }
      ],
      "translations": {
        "it": {
          "title": "Prefissi delle chiavi esterne",
          "changes": [
            "I nomi di entità in maiuscolo come PAZIENTE producono prefissi minuscoli coerenti per le chiavi esterne dello schema relazionale."
          ]
        },
        "zh": {
          "title": "外键前缀大小写修复",
          "changes": [
            "PAZIENTE 等全大写实体名在关系模式中会生成大小写一致的小写外键前缀。"
          ]
        }
      }
    },
    {
      "version": "1.5.23",
      "date": "2026-11-30",
      "title": "Cleaner diagrams and key labels",
      "changes": [
        {
          "category": "fix",
          "text": "Attribute stems meet rounded entity corners correctly. Composite key dots stay visible at the border."
        },
        {
          "category": "improvement",
          "text": "Automatic layout in designER, noER and designQT reduces overlaps. Grouped keys are easier to read in translatER exports."
        }
      ],
      "translations": {
        "it": {
          "title": "Diagrammi e chiavi più leggibili",
          "changes": [
            "I tratti degli attributi si raccordano agli angoli arrotondati delle entità. I punti delle chiavi composte restano visibili sul bordo.",
            "La disposizione automatica in designER, noER e designQT riduce le sovrapposizioni. Le chiavi raggruppate sono più leggibili nelle esportazioni di translatER."
          ]
        },
        "zh": {
          "title": "减少节点重叠与键标记错位",
          "changes": [
            "属性线更准确地连接实体圆角，复合键端点不再被边框遮挡。",
            "优化三个图形编辑器的自动布局，减少节点重叠。translatER 导出结果中的分组键也更易读。"
          ]
        }
      }
    },
    {
      "version": "1.5.22",
      "date": "2026-11-29",
      "title": "ISA direction and key notation",
      "changes": [
        {
          "category": "breaking",
          "text": "To draw an ISA link, select the child first and the parent second. This reverses the order used in 1.5.21."
        },
        {
          "category": "ui",
          "text": "An arc groups the stems of a composite key. An external identifier uses a bar and a terminal dot."
        }
      ],
      "translations": {
        "it": {
          "title": "Direzione ISA e notazione delle chiavi",
          "changes": [
            "Per creare un collegamento ISA seleziona prima il figlio e poi il padre. L’ordine è inverso rispetto alla versione 1.5.21.",
            "Un arco raggruppa i tratti di una chiave composta. Una barra con un punto finale indica l’identificatore esterno."
          ]
        },
        "zh": {
          "title": "ISA 连接方向与键标记",
          "changes": [
            "创建 ISA 时先选子实体，再选父实体。与 1.5.21 的点击顺序相反。",
            "复合键使用圆弧串联属性线，外部标识符使用横杆与端点标示。"
          ]
        }
      }
    },
    {
      "version": "1.5.21",
      "date": "2026-11-29",
      "title": "Editing identifiers and inheritance",
      "changes": [
        {
          "category": "new",
          "text": "Model recursive relationships with role names and use a component of a composite attribute as a primary key."
        },
        {
          "category": "fix",
          "text": "Deleting a selected attribute targets the correct field. More canvas and inspector edits now have an undo step, and empty ISA groups are cleaned up."
        }
      ],
      "translations": {
        "it": {
          "title": "Identificatori e generalizzazioni",
          "changes": [
            "Assegna nomi ai ruoli nelle associazioni ricorsive e usa una componente di un attributo composto come chiave primaria.",
            "La cancellazione agisce sull’attributo selezionato. Più modifiche sulla tela e nell’ispettore si possono annullare e i gruppi ISA vuoti vengono rimossi."
          ]
        },
        "zh": {
          "title": "标识符与继承编辑",
          "changes": [
            "递归联系可填写角色名称，复合属性的子属性也可作为主键。",
            "删除操作会作用于选中的属性，更多画布和面板编辑可以撤销，空 ISA 分组会自动清理。"
          ]
        }
      }
    },
    {
      "version": "1.5.20",
      "date": "2026-10-30",
      "title": "Desktop packaging notes",
      "changes": [
        {
          "category": "improvement",
          "text": "The Mac package documentation was revised in English. Windows users could still choose the installer or portable executable."
        }
      ],
      "translations": {
        "it": {
          "title": "Istruzioni per i pacchetti desktop",
          "changes": [
            "Le istruzioni in inglese del pacchetto Mac sono state riviste. Su Windows restava la scelta tra installazione ed eseguibile portatile."
          ]
        },
        "zh": {
          "title": "桌面包说明",
          "changes": [
            "更新了 Mac 包内的英文说明，Windows 继续提供安装版与便携版。"
          ]
        }
      }
    },
    {
      "version": "1.5.19",
      "date": "2026-10-30",
      "title": "Desktop download choices",
      "changes": [
        {
          "category": "compatibility",
          "text": "The release offered separate Windows installer and portable packages and introduced desktop packages for Mac users."
        }
      ],
      "translations": {
        "it": {
          "title": "Scelta dei pacchetti desktop",
          "changes": [
            "La versione offriva pacchetti Windows distinti per installazione e uso portatile e introduceva pacchetti desktop per Mac."
          ]
        },
        "zh": {
          "title": "桌面下载选项",
          "changes": [
            "这一版区分了 Windows 安装包和便携包，并开始提供 Mac 桌面包。"
          ]
        }
      }
    },
    {
      "version": "1.5.18",
      "date": "2026-10-30",
      "title": "Windows updates and ER imports",
      "changes": [
        {
          "category": "new",
          "text": "The installed Windows app can check GitHub for a new version and download the update from Settings."
        },
        {
          "category": "fix",
          "text": "Importing .er files preserves optional attributes marked (0,1). Plain attributes no longer receive a spurious cardinality badge."
        }
      ],
      "translations": {
        "it": {
          "title": "Aggiornamenti Windows e importazione ER",
          "changes": [
            "L’app installata su Windows può cercare nuove versioni su GitHub e scaricare l’aggiornamento dalle impostazioni.",
            "L’importazione dei file .er conserva gli attributi opzionali (0,1). Gli attributi semplici non mostrano più una cardinalità superflua."
          ]
        },
        "zh": {
          "title": "Windows 更新与 ER 导入",
          "changes": [
            "Windows 安装版可从设置中检查 GitHub 上的新版本并下载更新。",
            "导入 .er 文件时保留可选属性的 (0,1) 基数，普通属性不再多出基数标记。"
          ]
        }
      }
    },
    {
      "version": "1.5.17",
      "date": "2026-10-30",
      "title": "Desktop window controls",
      "changes": [
        {
          "category": "ui",
          "text": "The Windows app gained its own title bar and window controls. A new icon identifies it on the desktop and in browser tabs."
        }
      ],
      "translations": {
        "it": {
          "title": "Controlli della finestra desktop",
          "changes": [
            "L’app Windows ha una barra del titolo e comandi propri. Una nuova icona la identifica sul desktop e nelle schede del browser."
          ]
        },
        "zh": {
          "title": "桌面窗口控件",
          "changes": [
            "Windows 应用增加自有标题栏和窗口控件，桌面与浏览器标签页使用新的识别图标。"
          ]
        }
      }
    },
    {
      "version": "1.5.16",
      "date": "2026-10-30",
      "title": "Windows portable edition",
      "changes": [
        {
          "category": "compatibility",
          "text": "Run the bundled editors from a single Windows executable without configuring a browser or installing Node.js."
        }
      ],
      "translations": {
        "it": {
          "title": "Edizione portatile per Windows",
          "changes": [
            "Avvia gli editor da un solo eseguibile Windows senza configurare il browser o installare Node.js."
          ]
        },
        "zh": {
          "title": "Windows 便携版",
          "changes": [
            "打开一个 Windows 可执行文件即可使用内置编辑器，无需配置浏览器或安装 Node.js。"
          ]
        }
      }
    },
    {
      "version": "1.5.14",
      "date": "2026-10-29",
      "title": "Key details and mobile controls",
      "changes": [
        {
          "category": "ui",
          "text": "Select a composite or foreign key to read its details in a centred panel."
        },
        {
          "category": "fix",
          "text": "Generalisation menus stay open after a click. On phones the zoom control no longer covers the bottom dock."
        }
      ],
      "translations": {
        "it": {
          "title": "Dettagli delle chiavi e controlli mobili",
          "changes": [
            "Seleziona una chiave composta o esterna per leggerne i dettagli in un pannello centrale.",
            "Il menu delle generalizzazioni resta aperto dopo il clic. Sul telefono lo zoom non copre più la barra inferiore."
          ]
        },
        "zh": {
          "title": "键详情与移动端控件",
          "changes": [
            "点击复合键或外键，在居中面板中查看详情。",
            "修复泛化菜单点击后立即关闭的问题，移动端缩放控件也不再覆盖底栏。"
          ]
        }
      }
    },
    {
      "version": "1.5.13",
      "date": "2026-10-29",
      "title": "Back to the top",
      "changes": [
        {
          "category": "ui",
          "text": "Selecting the DB logo on the homepage closes the menu and scrolls back to the top."
        }
      ],
      "translations": {
        "it": {
          "title": "Torna in alto",
          "changes": [
            "Selezionando il logo DB nella pagina iniziale, il menu si chiude e la pagina torna in alto."
          ]
        },
        "zh": {
          "title": "快速返回页首",
          "changes": [
            "点击首页的 DB 标志会收起菜单并返回顶部。"
          ]
        }
      }
    },
    {
      "version": "1.5.12",
      "date": "2026-10-29",
      "title": "Undoable automatic layout",
      "changes": [
        {
          "category": "improvement",
          "text": "Entities are arranged in layers with relationship diamonds between them. Straight lines make paths easier to follow."
        },
        {
          "category": "new",
          "text": "Undo an automatic layout to recover the positions you arranged by hand."
        }
      ],
      "translations": {
        "it": {
          "title": "Disposizione automatica annullabile",
          "changes": [
            "Le entità sono organizzate a livelli, con i rombi delle associazioni tra i livelli. I tratti rettilinei facilitano la lettura.",
            "Annulla la disposizione automatica per recuperare le posizioni impostate a mano."
          ]
        },
        "zh": {
          "title": "自动布局支持撤销",
          "changes": [
            "实体按层排列，联系菱形移到层间空隙，直线连接方便追踪路径。",
            "不满意自动布局时，可以撤销并恢复手工摆放的位置。"
          ]
        }
      }
    },
    {
      "version": "1.5.11",
      "date": "2026-10-28",
      "title": "Load tools as needed",
      "changes": [
        {
          "category": "performance",
          "text": "Editor scripts load when their page opens, reducing the work needed to start the site."
        },
        {
          "category": "ui",
          "text": "Secondary menus close when you drag or zoom. A layered layout makes the reading direction of diagrams clearer."
        }
      ],
      "translations": {
        "it": {
          "title": "Strumenti caricati su richiesta",
          "changes": [
            "Gli script degli editor si caricano all’apertura della pagina corrispondente, riducendo il lavoro iniziale.",
            "I sottomenu si chiudono con il trascinamento o lo zoom. La disposizione a livelli rende più chiaro il verso di lettura."
          ]
        },
        "zh": {
          "title": "工具按需加载",
          "changes": [
            "进入相应页面时才加载编辑器脚本，减少首次打开网站时的处理量。",
            "拖动或缩放时自动收起二级菜单，分层布局让图的阅读方向更明确。"
          ]
        }
      }
    },
    {
      "version": "1.5.10",
      "date": "2026-10-28",
      "title": "A mobile workspace",
      "changes": [
        {
          "category": "ui",
          "text": "On narrow screens a compact header and bottom dock bring zoom, panel toggles and common actions within reach."
        }
      ],
      "translations": {
        "it": {
          "title": "Area di lavoro per dispositivi mobili",
          "changes": [
            "Sugli schermi stretti una testata compatta e una barra inferiore riuniscono zoom, pannelli e azioni frequenti."
          ]
        },
        "zh": {
          "title": "移动工作区重排",
          "changes": [
            "窄屏采用紧凑页头，缩放、侧栏开关和常用操作集中到底部。"
          ]
        }
      }
    },
    {
      "version": "1.5.9",
      "date": "2026-10-28",
      "title": "Keys inherited through relationships",
      "changes": [
        {
          "category": "fix",
          "text": "When an entity has no identifier of its own, a foreign key introduced through a relationship can identify the resulting table."
        }
      ],
      "translations": {
        "it": {
          "title": "Chiavi derivate dalle associazioni",
          "changes": [
            "Se un’entità non ha un identificatore proprio, una chiave esterna introdotta da un’associazione può identificare la tabella risultante."
          ]
        },
        "zh": {
          "title": "联系产生的外键可作为主键",
          "changes": [
            "当实体没有自身标识符时，联系引入的外键可以在关系模式中标识对应的表。"
          ]
        }
      }
    },
    {
      "version": "1.5.8",
      "date": "2026-10-28",
      "title": "More space on phones",
      "changes": [
        {
          "category": "ui",
          "text": "Toolbars wrap and quick actions scroll. On phones the ER and noER legends no longer overlap the controls."
        }
      ],
      "translations": {
        "it": {
          "title": "Più spazio sul telefono",
          "changes": [
            "Le barre vanno a capo e le azioni rapide scorrono. Sui telefoni le legende di ER e noER non coprono più i comandi."
          ]
        },
        "zh": {
          "title": "手机画布减少遮挡",
          "changes": [
            "工具栏可以换行，快捷操作可滚动，手机上的 ER 和 noER 图例不再与控件重叠。"
          ]
        }
      }
    },
    {
      "version": "1.5.7",
      "date": "2026-10-28",
      "title": "Clearer key roles",
      "changes": [
        {
          "category": "fix",
          "text": "An identifying foreign key is shown as a primary key when it stands alone. With other identifiers it appears as part of a composite key."
        }
      ],
      "translations": {
        "it": {
          "title": "Ruoli delle chiavi più chiari",
          "changes": [
            "Una chiave esterna identificante viene mostrata come primaria se è l’unica. Con altri identificatori compare nella chiave composta."
          ]
        },
        "zh": {
          "title": "区分主键与复合键",
          "changes": [
            "外键单独标识实体时显示为主键，与其他标识符共同使用时显示为复合键的一部分。"
          ]
        }
      }
    },
    {
      "version": "1.5.6",
      "date": "2026-10-28",
      "title": "A lighter workspace",
      "changes": [
        {
          "category": "ui",
          "text": "Attribute markers in the inspector match the circles on the diagram, making it easier to identify a field."
        },
        {
          "category": "removed",
          "text": "This release retired the dark theme and its controls in favour of a warm light palette."
        }
      ],
      "translations": {
        "it": {
          "title": "Un’area di lavoro chiara",
          "changes": [
            "Gli indicatori degli attributi nell’ispettore riprendono i cerchi del diagramma per facilitare il riconoscimento dei campi.",
            "In questa versione il tema scuro e i suoi controlli sono stati rimossi a favore di una tavolozza chiara."
          ]
        },
        "zh": {
          "title": "浅色工作区",
          "changes": [
            "属性面板使用与图中一致的圆点标记，更容易找到对应字段。",
            "这一版移除了深色主题及切换控件，改用暖色浅色界面。"
          ]
        }
      }
    },
    {
      "version": "1.5.5",
      "date": "2026-10-28",
      "title": "Reliable File menu",
      "changes": [
        {
          "category": "fix",
          "text": "The canvas no longer intercepts clicks on File commands. The workspace menu stays aligned to the right."
        }
      ],
      "translations": {
        "it": {
          "title": "Menu File accessibile",
          "changes": [
            "La tela non intercetta più i clic sui comandi del menu File. Il menu dell’area di lavoro resta allineato a destra."
          ]
        },
        "zh": {
          "title": "文件菜单可正常点击",
          "changes": [
            "画布不再拦截文件菜单的点击，工作区菜单也能保持右侧对齐。"
          ]
        }
      }
    },
    {
      "version": "1.5.4",
      "date": "2026-10-28",
      "title": "Canvas colours follow settings",
      "changes": [
        {
          "category": "fix",
          "text": "Lines, attribute circles, cardinalities, ISA markers and noER reference arrows no longer retain the previous blue accent."
        }
      ],
      "translations": {
        "it": {
          "title": "Colori della tela coerenti",
          "changes": [
            "Linee, cerchi degli attributi, cardinalità, simboli ISA e frecce di riferimento di noER non conservano più il blu precedente."
          ]
        },
        "zh": {
          "title": "画布跟随强调色",
          "changes": [
            "连线、属性圆点、基数、ISA 标记与 noER 引用箭头不再残留原先的蓝色。"
          ]
        }
      }
    },
    {
      "version": "1.5.3",
      "date": "2026-10-28",
      "title": "Seven accent colours",
      "changes": [
        {
          "category": "new",
          "text": "Pick an accent in Settings. Buttons, tabs, focus indicators and diagram legends follow your choice."
        },
        {
          "category": "ui",
          "text": "Vector icons keep tool symbols sharp when the interface is enlarged."
        }
      ],
      "translations": {
        "it": {
          "title": "Sette colori di accento",
          "changes": [
            "Scegli il colore di accento nelle impostazioni. Pulsanti, schede, indicatori di messa a fuoco e legende lo adottano.",
            "Le icone vettoriali restano nitide quando ingrandisci l’interfaccia."
          ]
        },
        "zh": {
          "title": "七种强调色",
          "changes": [
            "在设置中选择强调色，按钮、标签页、焦点提示和图例会同步更新。",
            "工具图标改用矢量绘制，放大界面时更清晰。"
          ]
        }
      }
    },
    {
      "version": "1.5.2",
      "date": "2026-10-28",
      "title": "Navigation in one bar",
      "changes": [
        {
          "category": "ui",
          "text": "The top-right control expands in place to show page links. Floating panels separate tools from the drawing area."
        }
      ],
      "translations": {
        "it": {
          "title": "Navigazione in una sola barra",
          "changes": [
            "Il controllo in alto a destra si espande per mostrare i collegamenti. I pannelli mobili separano gli strumenti dal disegno."
          ]
        },
        "zh": {
          "title": "导航合并到一栏",
          "changes": [
            "右上角导航原地展开页面链接，浮动面板让工具与绘图区的边界更清楚。"
          ]
        }
      }
    },
    {
      "version": "1.5.1",
      "date": "2026-10-28",
      "title": "A smaller menu",
      "changes": [
        {
          "category": "ui",
          "text": "The menu opens beside its button on desktop and mobile. Settings moves inside it, leaving the page visible."
        }
      ],
      "translations": {
        "it": {
          "title": "Un menu più compatto",
          "changes": [
            "Il menu si apre accanto al pulsante su computer e telefono. Le impostazioni sono nel menu e la pagina resta visibile."
          ]
        },
        "zh": {
          "title": "更轻巧的菜单",
          "changes": [
            "桌面和手机上的菜单改为紧邻按钮展开，设置收进菜单，打开时仍能看到当前页面。"
          ]
        }
      }
    },
    {
      "version": "1.5.0",
      "date": "2026-10-28",
      "title": "Shared navigation and About",
      "changes": [
        {
          "category": "new",
          "text": "Open the shared menu to switch tools or visit About for project and author information."
        },
        {
          "category": "ui",
          "text": "Pages, controls and overlays now use the same typography and styling as the landing page."
        }
      ],
      "translations": {
        "it": {
          "title": "Menu comune e informazioni",
          "changes": [
            "Apri il menu comune per cambiare strumento o consultare la pagina con le informazioni sul progetto e sull’autore.",
            "Pagine, controlli e finestre in sovrimpressione riprendono tipografia e stile della pagina iniziale."
          ]
        },
        "zh": {
          "title": "统一导航和关于页面",
          "changes": [
            "通过统一菜单切换工具，或前往关于页面了解项目和作者。",
            "页面、控件与浮层延续首页的字体和视觉风格。"
          ]
        }
      }
    },
    {
      "version": "1.4.0",
      "date": "2026-10-28",
      "title": "A new homepage",
      "changes": [
        {
          "category": "ui",
          "text": "Large type, a scrolling presentation and direct links to the editors introduce each tool as you move down the page."
        }
      ],
      "translations": {
        "it": {
          "title": "Una nuova pagina iniziale",
          "changes": [
            "Titoli grandi, una presentazione a scorrimento e collegamenti diretti agli editor illustrano gli strumenti lungo la pagina."
          ]
        },
        "zh": {
          "title": "首页重新设计",
          "changes": [
            "首页采用大标题和滚动展示，逐一介绍工具并提供进入编辑器的链接。"
          ]
        }
      }
    },
    {
      "version": "1.3.0",
      "date": "2026-10-28",
      "title": "Interactive model previews",
      "changes": [
        {
          "category": "new",
          "text": "Compare four views of one model on the homepage. Browse examples and try the interactive playground before opening an editor."
        }
      ],
      "translations": {
        "it": {
          "title": "Anteprime interattive dei modelli",
          "changes": [
            "Confronta quattro viste dello stesso modello nella pagina iniziale. Esplora gli esempi e prova l’area interattiva prima di aprire un editor."
          ]
        },
        "zh": {
          "title": "交互式模型预览",
          "changes": [
            "首页可以切换同一模型的四种视图，浏览案例，在进入编辑器前先动手体验。"
          ]
        }
      }
    },
    {
      "version": "1.2.0",
      "date": "2026-10-28",
      "title": "Stable attribute connections",
      "changes": [
        {
          "category": "fix",
          "text": "Dragging an attribute around an entity or relationship keeps its line attached to the correct owner."
        }
      ],
      "translations": {
        "it": {
          "title": "Attributi collegati correttamente",
          "changes": [
            "Spostando un attributo attorno a un’entità o associazione, la linea resta collegata all’elemento corretto."
          ]
        },
        "zh": {
          "title": "拖动属性时保持连接",
          "changes": [
            "在实体或联系周围拖动属性时，连线会跟随移动并保持连接到正确的对象。"
          ]
        }
      }
    },
    {
      "version": "1.1.1",
      "date": "2026-10-28",
      "title": "Room for long key names",
      "changes": [
        {
          "category": "fix",
          "text": "The foreign key selectors now occupy separate full-width rows, so long names no longer squeeze the next field."
        }
      ],
      "translations": {
        "it": {
          "title": "Più spazio per i nomi delle chiavi",
          "changes": [
            "I selettori delle chiavi esterne ora occupano righe separate a tutta larghezza, lasciando spazio ai nomi lunghi."
          ]
        },
        "zh": {
          "title": "长外键名称更易读",
          "changes": [
            "外键来源和字段选择器改为各占一行，较长的名称不会再挤压相邻控件。"
          ]
        }
      }
    },
    {
      "version": "1.1.0",
      "date": "2026-10-28",
      "title": "Foreign keys on entities",
      "changes": [
        {
          "category": "new",
          "text": "Choose a related entity and its primary key in the inspector. The reference appears inside the receiving entity."
        }
      ],
      "translations": {
        "it": {
          "title": "Chiavi esterne nelle entità",
          "changes": [
            "Scegli nell’ispettore un’entità collegata e la sua chiave primaria. Il riferimento appare nell’entità di destinazione."
          ]
        },
        "zh": {
          "title": "在实体上查看外键",
          "changes": [
            "在属性面板选择关联实体及其主键，即可在引用方实体中看到外键。"
          ]
        }
      }
    },
    {
      "version": "1.0.0",
      "date": "2026-10-28",
      "title": "Database design in the browser",
      "changes": [
        {
          "category": "new",
          "text": "Draw ER diagrams, model documents, build relational algebra trees and write relational schemas in four editors."
        },
        {
          "category": "compatibility",
          "text": "Open the site locally, keep models in your browser and choose English, Italian or Chinese."
        }
      ],
      "translations": {
        "it": {
          "title": "Progettazione di database nel browser",
          "changes": [
            "Disegna diagrammi ER, modella documenti, costruisci alberi di algebra relazionale e scrivi schemi relazionali in quattro editor.",
            "Apri il sito in locale, salva i modelli nel browser e scegli inglese, italiano o cinese."
          ]
        },
        "zh": {
          "title": "浏览器里的数据库设计",
          "changes": [
            "四个编辑器分别用于绘制 ER 图、设计文档模型、构建关系代数树和编写关系模式。",
            "可以直接打开本地网页，在浏览器保存模型，并使用英语、意大利语或中文。"
          ]
        }
      }
    }
  ]
};
