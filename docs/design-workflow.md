# NKDB 建模工作流与兼容边界

| 工具 | 原有入口 | 本次可用操作 |
| --- | --- | --- |
| designER | 实体、属性、联系、ISA | 在检查器检查复合候选标识、基数上下界、派生来源和循环。多值属性可预览提取为弱实体和标识联系，再确认或撤销 |
| translatER | 表与字段、ER 转换、文本与 DDL | 切换表格视图核对类型、键和引用。在字段菜单选择目标表及列。只有同组字段才组成复合外键，顺序须匹配目标键 |
| noER | 集合与文档 | 编辑嵌套字段。标准版可从 JSON 样本推断结构，导出 JSON Schema 或 MongoDB 校验器。样本不能证明所有文档满足约束 |
| designQT | 运算树 | 使用关系表目录，校验字段与运算，编辑支持的表达式子集并导出 ASCII、LaTeX 或 MathML |

## 操作和数据

标准版项目管理中的数据字典可检索及导出筛选结果。改名前核对明确关联的字段，重名不代表同一对象。域的范围和示例只作为设计信息。历史比较按对象路径展示差异，仅支持部分变更单独恢复。先保存版本或导出项目副本，再导入和调整旧模型。

- EN · Select a field → Edit reference. Match the target key order. Preview imported DDL and check unsupported clauses before saving.
- IT · Seleziona un campo → Modifica riferimento. Rispetta l’ordine della chiave di destinazione. Controlla l’anteprima e le clausole non supportate prima di salvare.
- 中文 · 点击字段 → 编辑外键引用。按目标键的顺序分组。导入 DDL 后先核对预览与未支持的语句，再保存。

标准版可在字段菜单打开函数依赖，输入 A,B → C 等依赖。分析器按给定依赖计算闭包、候选键和最小覆盖。只有确认值为原子值后才解释范式与 3NF 综合结果。上限 16 字段，达到预算时中止。此分析不连接或查询数据库。

## 实现与迁移

- models.ts 读取旧 ER 与嵌套文档，保留扩展信息并为缺少 ID 的字段分配标识。保留原始文件，首次保存后重开核对标识。未设计对未来文件版本的降级转换。
- er-schema.ts 生成带可选 sources 的关系模式。schema-merge.ts 优先按来源匹配，兼容无来源的旧名称。重复角色、同名手工列需要人工复核。合并保留现有手工列，不承诺双向三方合并。
- tr-reference.ts 同时检查外键的表列 ID、名称、顺序及目标唯一性。schema-export.ts 生成四种方言的子集。无效引用可能只返回错误注释。tr-import.ts 解析部分 CREATE / ALTER 语句，仅供预览和追加，不能无损往返任意 DDL。
- design-index.ts 和 dictionary.ts 处理项目级索引与重命名。restore-change.ts 在副本上检查稳定路径与引用，拒绝不支持的变更。自由表达式、外部引用及无法分辨的旧链接须手动核对。

## 本地验证

从仓库根执行 npm --prefix next run build 与 npm --prefix next run exam。静态服务指向 next/dist，将 TEST_URL 设为 http://localhost:4174/。运行 next/test_design_index.py、next/test_design_restore.py、next/test_er_identifiers.py、next/test_tr_reference.py，另用 Node 执行 next/test_schema_merge.mjs、next/test_er_extraction.mjs、next/test_noer_schema.mjs、next/test_algebra_text.mjs 与 next/test_tr_import.mjs。旧 test_serializers.py 仍需单独对照，不能用新测试替代。

## NKDB 4.x 一致性检查补充

- designER 的字段名推断用于缺少显式类型时。检查复合键和外键转换时，核对源 ID、列序及显式类型，不能只比字段名。
- translatER 的 DDL 在本地解析。导入前核对限定名与复合外键规则。相同名称、不同限定作用域不自动合并。用户输入不作为数据库执行样例。
- noER 字符串长度按 Unicode 码点计数。组合字符可能占多个码点。生成结果经同一验证器复核，超过预算或没有找到合法样例时保留原输入。
- designQT 升序按 NULL、布尔、数值、字符串排序。字符串逐 Unicode 码点比较，不做区域排序或归一化。相同键保留原次序，排名按排序键判断并列。SQLite BINARY 对照使用合法 Unicode 文本，布尔与数字保持不同类型。
- 在项目根目录运行 node next/test_quality.mjs 检查上述固定样例。浏览器回归见 next/test_ddl_merge_ui.py 和 next/test_version_pair.py。
