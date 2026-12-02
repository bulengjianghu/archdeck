# 原则目录的冻结副本（E2E）

`h5p-arch-desk/` 是 `round29/backfill` 377d9230 的 `model/h5p-arch-desk/principles/` 原样复制。
冻结快照（`tests/fixtures/frozen/`，L54）早于原则链，没有这个目录；E2E 每轮在临时模型根目录里把它放进冻结的本项目（`e2e/modelRoot.ts`），
页面经真端点（`vite/principlesRoutes.ts`）读。自描述的原则以后再改，E2E 不跟着变；冻结快照换代（带上 principles/）后删掉这里。
