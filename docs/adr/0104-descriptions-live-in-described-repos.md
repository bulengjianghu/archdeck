# ADR-0104：试点项目的架构描述随被描述仓库存放

- 状态：已采纳
- 日期：2026-12-04
- 决策人：项目负责人
- 关联：ADR-0001（决策 B 的修订）、G1、G22、E5

## 背景

ADR-0001 采用决策 B：全部描述集中在 `archdeck/model/<项目>/`。试点跑通后暴露出两点：

1. 描述与被描述代码不在一个仓库，「描述落后 N 个提交」（G22）要靠人在两个仓库间来回对齐，`source.commit` 的更新永远滞后于代码；
2. 试点项目的描述因此一直不进任何 git 仓库（`.gitignore` 刻意留在本地），描述自身的演化没有历史（E5 的提交列表为空）。

## 选项

| 选项 | 优点 | 缺点 |
|---|---|---|
| A. 维持 ADR-0001（描述都在 archdeck/model/） | 单一根目录，发现逻辑最简单 | 同步负担照旧；描述无版本历史 |
| B. 描述移到被描述仓库根的 `archdeck/`，架构台按工作区扫描发现 | 描述与代码同仓库同提交演化；提交描述即可清零「描述落后」胶囊；描述获得被描述仓库的 git 历史 | 发现逻辑要从「单模型根扫描」扩为「多根注册表」；描述进被描述仓库的评审流程 |

## 结论

采用 B。三个试点项目的描述迁到各自仓库根的 `archdeck/` 目录（`gix3/archdeck/`、`h5player/archdeck/`、`media-platform/archdeck/`，后者内部项目 ID 仍是 `media-web-player`）；自项目描述留在 `model/archdeck/`（自举：本仓库的描述随本仓库）。

发现机制（`vite/modelProjects.ts`，项目 ID → 描述目录的注册表，先到先得）：

1. `ARCH_PROJECT_DIR_<项目>`（大写、非 `[A-Z0-9]` 转下划线，同 `ARCH_SOURCE_ROOT_<项目>`）逐项目直接指定；
2. 主模型根（`ARCH_MODEL_ROOT` 或 `model/`，ADR-0001 语义不变）下的子目录，ID＝子目录名；
3. 工作区扫描：工作区根目录（G1）每个子目录 D 下的 `archdeck/system.yaml` 是一个项目，ID 取 `system.yaml` 的 `system.id`（与目录名解耦）。只在 `ARCH_MODEL_ROOT` 未设时扫描——它整根接管模型目录，E2E/单测靠这一点与真工作区隔离。

读取与写入（`readProject`、`governanceDir`、写层 `projectDir`、lint、CLI/MCP、开发服务器）一律经注册表定位；开发服务器对每个发现的描述目录开文件监听。`listProjectIds` / `isProjectId` / `resolveModelRoot` / `workspaceRoot` 的定义收进该模块（依赖叶子），`readModelDir` / `readSource` 再导出，避免文件的环度上升（cycle.grew 是 error）。

## 后果

1. 描述的 git 历史（E5）= 被描述仓库的历史：提交描述后版本切换、提交快照、设计基线自动可用；未提交时为空。
2. 「描述落后 N 个提交」（G22）随描述进仓库可以在同一次提交里清零；描述未提交（工作区改动）不算提交数，胶囊口径不变。
3. 描述文件出现在被描述仓库的源码清单里（G2 列出未跟踪未忽略文件），各描述的 `source-ignore.yaml` 增补 `archdeck/**`，描述不是被描述系统的源码；忽略清单是人拥有文件，增补后 `arch own` 重新登记指纹。
4. 工作区里新增一个带 `archdeck/` 描述的项目，开发服务器要重启才能发现（主模型根下的新项目仍是实时的）；`ARCH_WORKSPACE_ROOT` 缺省仍为本包往上三级，本仓库独立检出后要指到工作区（README 环境变量表）。
5. E2E 不变（ADR-0077）：临时模型根目录里试点项目改从注册表发现的描述目录复制，仍按项目 ID 摆放；`ARCH_MODEL_ROOT` 恒设，工作区扫描不生效。
6. ADR-0001 的单根语义保持：`ARCH_MODEL_ROOT`、`model/` 缺省、`listProjectIds` 的行为全部不变；自项目与夹具继续走主根。
