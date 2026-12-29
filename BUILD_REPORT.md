# chromatic MSVC 构建报告

> **构建日期**：2026-12-25　|　**构建结果**：✅ 成功（`[100%] build ok, spent 8.688s`，退出码 0）
> **项目来源**：[std-microblock/chromatic](https://github.com/std-microblock/chromatic)（chromatic 分支）
> **本地源码**：`E:\Documentss\chromatic`

---

## 目录

1. [项目简介](#1-项目简介)
2. [构建产物（重点）](#2-构建产物重点)
3. [环境与工具链](#3-环境与工具链)
4. [网络限制与解决方案](#4-网络限制与解决方案)
5. [源码获取与版本固定](#5-源码获取与版本固定)
6. [构建目标与依赖关系](#6-构建目标与依赖关系)
7. [依赖层修复明细](#7-依赖层修复明细)
8. [chromatic 源码修复明细（6 处）](#8-chromatic-源码修复明细6-处)
9. [构建过程时间线](#9-构建过程时间线)
10. [重新构建指南](#10-重新构建指南)
11. [已知限制与注意事项](#11-已知限制与注意事项)
12. [附录：所有被修改/新增的文件清单](#12-附录所有被修改新增的文件清单)

---

## 1. 项目简介

**chromatic** 是 BetterNCM 的重写后继项目，一个基于 **C++23** 的通用 Chromium/V8 注入修改器（universal Chromium/V8 injection modifier），主要目标进程为 **QQ NT** 等内嵌 Chromium 的应用。核心能力：

- 通过 **blook**（inline hook / 内存扫描库）挂钩目标进程模块；
- 通过 **breeze-js**（内嵌 QuickJS）提供脚本引擎；
- 通过 **yalantinglibs** 共享内存实现主进程 ↔ 渲染进程的 **IPC**（序列化用 reflect-cpp JSON）；
- 使用 **xmake** 构建，上游默认面向 **clang/LLVM** 工具链（源码中大量 `#ifdef __llvm__` 分支）。

本次任务是在**仅有 MSVC**（无 clang/LLVM）且**GitHub 直连被阻断**的 Windows 环境下完成完整构建。经用户确认，采取「继续用 MSVC 逐个修补」策略，未安装 LLVM。

---

## 2. 构建产物（重点）

### 2.1 最终产物

| 产物 | 绝对路径 | 大小 | 类型 | 生成时间 |
|---|---|---|---|---|
| **chromatic.dll**（主产物） | `E:\Documentss\chromatic\build\windows\x64\release\chromatic.dll` | **6,221,824 字节**（≈ 5.93 MiB） | PE32+ executable for MS Windows 6.00 (DLL), x86-64, 6 sections | 2026-12-25 19:04 |
| **chromatic_ipc.lib**（静态 IPC 库） | `E:\Documentss\chromatic\build\windows\x64\release\chromatic_ipc.lib` | 4,315,606 字节（≈ 4.12 MiB） | COFF 静态库（x64） | 2026-12-25 19:04 |

- `chromatic.dll` 已通过 `file` 命令与 MZ/PE 头校验，为有效的 64 位 Windows 动态链接库；
- 该 DLL 即注入 QQ NT 等目标进程使用的最终二进制（注入/部署未在本次任务范围内执行）。

### 2.2 依赖包安装位置

| 类别 | 位置 | 内容 |
|---|---|---|
| 项目本地定义的依赖包（`deps/*.lua`） | `E:\Documentss\chromatic\build\.packages\` | blook（已核实：`build\.packages\b\blook\`）等 |
| xmake 官方仓库包 | `C:\Users\CN173\AppData\Local\.xmake\packages\` | asio、async_simple、breeze-js、cinatra、cpptrace、ctre、cxxopts、enchantum、frozen、gtest、iguana、openssl、reflect-cpp、yalantinglibs、yyjson |
| 下载缓存（预放置的 zip） | `C:\Users\CN173\AppData\Local\.xmake\cache\packages\2612\...` | 各源码压缩包（双命名 + 真实 sha256，用于跳过网络下载） |

---

## 3. 环境与工具链

| 组件 | 版本 / 路径 | 说明 |
|---|---|---|
| 操作系统 | Windows 11（NT 10.0.26300）x64 | |
| C++ 编译器 | **MSVC 14.52.37025**（VS 2026 Community v18，工具集 v145） | 系统上唯一安装的 MSVC 工具集；vcvars64：`C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat` |
| 构建系统 | **xmake v3.1.3+HEAD.e844abc40** | `C:\Program Files\xmake\xmake.exe` |
| Perl | Strawberry Perl 5.42.3.2（便携版） | `E:\Documentss\tools\strawberry-perl`（openssl 构建需要） |
| NASM | `C:\Users\CN173\AppData\Local\bin\NASM` | openssl 汇编优化需要 |
| Node.js | v24.14.1 | breeze-js bindgen 原本需要（已绕过，见 §7.2） |
| clang/LLVM | **未安装**（刻意绕过） | 用户选择不安装，所有 clang 依赖点均已替换/绕过 |

> **MSVC 环境注意事项**：在 Git Bash 中手动调用 `cl` 时，需把 `call vcvars64.bat` 写进 .bat 文件内部（引号无法穿透 `cmd //c '...'`），且不要重定向 vcvars 输出（`>nul` 会破坏 cl 的 PATH 设置）。cl 输出为 GBK 编码，grep 需加 `-a`；ANSI 色码用 `sed -E 's/\x1b\[[0-9;]*m//g'` 剥离。

---

## 4. 网络限制与解决方案

**限制**：本机 `github.com` 直连被重置（TCP reset），git clone 与 release 下载均不可用；`codeload.github.com` 可直连；`download.qt.io` 的 jom 包 404。

**解决方案**：

1. **codeload zip 直下**：所有 GitHub 源码改用 `https://codeload.github.com/<owner>/<repo>/zip/<commit>` 获取；
2. **gh-proxy.com 镜像**：xmake 全局 `proxy_pac` 设为 `E:/Documentss/chromatic/scripts/ghmirror.lua`，把 github.com 请求重写为 `https://gh-proxy.com/` 前缀（codeload 跳过），对 xmake 内部的压缩包下载与 git clone 均验证有效；
3. **预放置压缩包跳过下载**：把已下载的 zip 预先放入 `%LOCALAPPDATA%\.xmake\cache\packages\2612\<首字母>\<包名>\<版本>\`，**同时以两种命名放置**（URL basename 与 `<name>-<version>.zip`），并把包脚本中的 `"SKIP"` 占位哈希替换为**真实 sha256**（GitHub 归档是确定性的，本地计算值与镜像下载一致），xmake 校验通过后完全跳过网络。

---

## 5. 源码获取与版本固定

全部源码于 2026-12-25 以 codeload zip 方式获取（无 `.git` 历史）：

| 组件 | 固定版本/提交 | 存放位置 | 备注 |
|---|---|---|---|
| chromatic 主仓库 | chromatic 分支 | `E:\Documentss\chromatic` | 项目根 |
| blook | commit `0345791b` | `E:\Documentss\chromatic\deps\blook\` | blook main 的 HEAD 缺 CMakeLists.txt，必须用 chromatic 钉住的提交 |
| zasm（blook 的 external） | zyantific/zasm commit `edd30ff` | `deps\blook\external\zasm\` | |
| Zydis | v4.1.0 | `E:\Documentss\chromatic\deps\zydis\` | 预组装，供 blook 的 CMake FetchContent 离线使用 |
| Zycore（Zydis 依赖） | commit `74620ee` | `deps\zydis\dependencies\zycore\` | |
| breeze-js | commit `4a1556ef`（版本号 `20250621.3`） | xmake 包缓存 | zip sha256：`dbf59a03accfcb04dab3be314ca3825764699e722acdab163d336b428f3b6551` |
| cpp-ipc | — | `E:\Documentss\chromatic\deps\cpp-ipc\` | 上游已删除该子模块但 `xmake.lua` 仍 include 其包脚本，见 §7.1 |

---

## 6. 构建目标与依赖关系

`E:\Documentss\chromatic\xmake.lua` 定义了 3 个目标：

| 目标 | 类型 | 依赖包 | 说明 |
|---|---|---|---|
| `chromatic_ipc` | static（静态库） | yalantinglibs、reflect-cpp | 共享内存 IPC 层 → 产出 `chromatic_ipc.lib` |
| `chromatic` | shared（DLL） | blook、breeze-js、reflect-cpp、yalantinglibs、cpptrace；`add_deps("chromatic_ipc")` | **主产物** → 产出 `chromatic.dll` |
| `chromatic_ipc_test` | binary（测试） | gtest、yalantinglibs；`add_deps("chromatic_ipc")` | 本次**未构建** |

已安装的依赖包全景（含传递依赖）：**blook、breeze-js、async_simple、cinatra、yalantinglibs、reflect-cpp v0.27.1、cpptrace v0.8.3、openssl 1.1.1-w、yyjson、iguana、asio、ctre、enchantum、frozen、cxxopts、gtest**。

---

## 7. 依赖层修复明细

### 7.1 `deps/cpp-ipc.lua` — 手写占位包脚本

- **问题**：上游删除了 cpp-ipc 子模块，但根 `xmake.lua` 仍 `includes("deps/cpp-ipc.lua")`，缺失该文件直接导致工程无法解析。
- **分析**：项目中没有任何 target 实际使用 cpp-ipc 包（IPC 走 yalantinglibs 的 shared_memory），该文件只需能被 xmake 解析即可。
- **修复**：手写了一个最小可解析的 `deps/cpp-ipc.lua`。

### 7.2 `deps/breeze-js.lua` — URL/哈希修正 + bindgen 绕过 clang++

- **问题 1（网络）**：原包脚本用 git URL（被墙）且版本哈希为无效占位 `"SKIP"`。
  **修复**：改为 codeload zip 直链（commit `4a1556ef`），版本定为 `20250621.3`，填入本地计算的真实 sha256 `dbf59a03...b6551`；zip 预放置到包缓存（双命名）。依赖 yalantinglibs(ssl)，`on_test` 使用 c++23。
- **问题 2（clang 依赖，configure 第 12 轮失败）**：`breezejs.bindgen` 规则（`bindgen.lua`）声明处理 `.breezejs.cc` 并运行 `npx breeze-bindgen@latest`，后者会 spawn `clang++ -Xclang -ast-dump=json` 重新生成绑定文件 → 本机无 clang → `spawnSync clang++ ENOENT` → 安装失败。
  **分析**：生成产物 `binding_types.breezejs.qjs.h`（6,847 字节）与 `.d.ts`（3,870 字节）**已提交在钉住的源码里**（`binding_types.breezejs.cc` 只是 27 字节的 include 标记；`script.cc:3` 直接引用 `.qjs.h`），QuickJS 与 breeze-js-runtime 本体编译在第 12 轮已成功，bindgen 是唯一阻塞点。
  **修复（免装 LLVM）**：在 `deps/breeze-js.lua` 的 `on_install` 中（`package.tools.xmake.install` 之前）加一条 `io.replace`，把 `bindgen.lua:86` 的 `os.vrunv(bindgen_tool.program, argv)` 整行注释掉，使 bindgen 变为 no-op，直接使用仓库内预生成的绑定文件。放在 `on_install` 里的原因见 §10 注意事项 3。

### 7.3 reflect-cpp v0.27.1 — MSVC C3539 官方包补丁

- **问题**：`rfl/view_t.hpp:14` 与 `rfl/internal/processed_t.hpp:19` 使用 `std::invoke_result_t<decltype(Processors<Ps...>::template process<T, ptr>), ptr>`，其中 `process` 是 `static auto` 返回类型函数。**MSVC 拒绝为 decltype 中"被引用（未调用）"的函数推导 auto 返回类型** → `error C3539: a template argument cannot be a type containing 'auto'`。c++20/c++23/c++latest/`/permissive` 均无编译选项可绕过。
- **修复**：把两处改写为真实调用形式强制推导：
  ```cpp
  decltype(Processors<Ps...>::template process<T, ptr>(std::declval<ptr>()))
  ```
  经综合测试文件（struct + vector + variant/tagged-union + named_tuple + DefaultIfMissing）验证通过。
- **持久化**：改为规范做法 —— 在 `C:\Users\CN173\AppData\Local\.xmake\repositories\xmake-repo\packages\r\reflect-cpp\xmake.lua` 第 29-30 行添加：
  ```lua
  add_patches("0.27.1", "patches/msvc-auto-deduce.patch",
              "138c696145f7a3c816a5c432772b327a24338a4c0279f029685027fc61c2d743")
  ```
  补丁文件 `patches/msvc-auto-deduce.patch`（同目录创建，`patch -p1 --dry-run` 退出码 0）同时改写上述两个头文件。`add_patches` 在每次解包后自动应用，可跨重装存活。另将该脚本 5 处 `on_test` 的 `languages = "c++20"` 改为 `"c++23"`（行 58/169/187/205/223）。
- **备注**：reflect-cpp 中另有约 10 处类似的 `invoke_result<decltype(auto_fn)>` 写法（ptr_named_tuple_t、tag_t、Field、field_tuple_t 等）在本项目中**未被触发**，未打补丁；若未来命中，套用同一变换即可。

### 7.4 openssl 1.1.1-w — Perl/NASM 环境 + 强制 nmake

- **问题**：构建需要 Perl 与 NASM；官方包脚本优先使用 jom（多线程 make），但 `download.qt.io` 的 `jom_1.1.4.zip` 已 404。
- **修复**：修补 `...\xmake-repo\packages\o\openssl\xmake.lua` 的 `on_install("windows")`：
  - 用 `os.setenv` 把 `E:\Documentss\tools\strawberry-perl\perl\bin`、`...\c\bin`、`C:\Users\CN173\AppData\Local\bin\NASM` 前置到 PATH；
  - 两处 jom 分支用 `if false then` 短路，强制走 nmake。
- **代价**：nmake 单线程，openssl 编译耗时 20–40 分钟（一次性）。

### 7.5 async_simple / cinatra / yalantinglibs — zip 直链 + 真实哈希 + 预放置

- **问题**：三个包脚本默认 git clone GitHub（被墙），部分版本哈希为 `"SKIP"` 占位。
- **修复**：修补 `...\xmake-repo\packages\{a\async_simple, c\cinatra, y\yalantinglibs}\xmake.lua`：前置 `https://github.com/.../archive/$(version).zip` 形式的 URL，替换 `"SKIP"` 为真实 sha256；对应 zip 预放置到各自 `%LOCALAPPDATA%\.xmake\cache\packages\2612\...` 版本目录（双命名），xmake 完全跳过网络下载。

### 7.6 `deps/blook.lua` — Zydis FetchContent 离线化

- **问题**：blook 依赖 zasm，zasm 的 CMake 用 FetchContent 从 GitHub git-clone Zydis（被墙）。
- **修复**：
  - 向 blook 的 CMake 传 `-DFETCHCONTENT_SOURCE_DIR_ZYDIS=<scriptdir>/zydis`，指向预组装的 `deps\zydis\`（v4.1.0 + zycore `74620ee`）；
  - zycore 头文件拷贝路径重定向为 `os.scriptdir()/zydis/...`。

---

## 8. chromatic 源码修复明细（6 处）

> 上游源码面向 clang，MSVC 下问题按编译顺序逐个暴露。以下 6 处修复涉及 4 个文件，全部为最小改动，不改变运行语义（除注明外）。

### 修复 1：`src\hooks\wait_for_module_load.cc` — 非法 `[in]` SAL 注记（编译错误）

- **错误码**：C2187（`'['` 意外）、C2065（`'in'` 未声明）、C2059、C2562
- **根因**：第 50-51、58-59 行 `LoadLibraryExA/W` 钩子 lambda 参数表里写了裸 `[in]` 注记（如 `+[]([in] LPCSTR lpLibFileName, ...)`）。裸 `[in]` 在**任何** C++ 编译器中都是语法错误（项目中无任何宏定义 `in`/`out`），属上游笔误，仅此一文件、共 4 处。
- **修复**：删除全部 `[in]`：
  ```cpp
  LoadLibraryExAHook->install(+[](LPCSTR lpLibFileName,
                                  HANDLE hFile, DWORD dwFlags) -> HMODULE {
  ```
  （W 版本同理用 `LPCWSTR`。）纯文档性注记，零语义影响。

### 修复 2：`src\config.cc:79` — 未定义的 `dbgout`（编译错误）

- **错误码**：C3861（找不到标识符 `dbgout`）
- **根因**：`#ifdef __llvm__`（第 34 行）/ `#else`（第 76 行）的 MSVC 分支调用了 `dbgout(...)`，该符号**全项目零定义**（非 MSVC 分支用的是 std::cerr/ELOGFMT）——上游从未在 MSVC 下编译过此分支。
- **修复**：替换为本文件已在使用的 `std::cerr`：
  ```cpp
  std::cerr << "We don't support loading config file when compiled with MSVC "
               "because of a bug in MSVC." << std::endl;
  ```
  （注意：「MSVC 下不支持加载配置文件」本身就是上游设计，此修复只是让该分支可编译。）

### 修复 3：`ipc\ipc.h` — `test_serializable_struct` 的 `vector<char>` 字段（编译错误）

- **错误码**：C2338 `"Unsupported type."`（触发点：reflect-cpp `json/Reader.hpp:189` 的 `to_basic_type` static_assert）
- **根因**：`static_assert(StructPackSerializable<test_serializable_struct>)` 在 `use_struct_pack=false` 下实例化 `rfl::json::read`；结构体字段 `std::vector<char> c` 经 `ParserVectorstring` 路由到 `to_basic_type<Vectorstring>`，而 **reflect-cpp 的 JSON Reader 设计上没有 Vectorstring（=vector\<char\>）分支**——只有二进制格式（cbor/cereal/flexbuf/ubjson/capnproto）有；JSON 要求原生 `std::string`。
- **影响面核查**：全项目只有这个**编译期自检用**结构体会 JSON 序列化 `vector<char>`；真正运行时的 `packet` 结构只用 size_t/std::string/DWORD/bool；`blink_parse_html_manipulator.cc` 的 `std::optional<std::vector<char>>` 是原始缓冲区，从不进 rfl。
- **修复**：
  ```cpp
  struct test_serializable_struct {
    int a;
    float b;
    // local fix: reflect-cpp JSON has no Vectorstring (std::vector<char>) branch in to_basic_type
    // (only the binary formats cbor/cereal/flexbuf/ubjson/capnproto do); JSON-native string instead.
    std::string c;
  };
  ```

### 修复 4：`src\context.cc` 行 30/43/48 — cpptrace × std::format（编译错误）

- **错误码**：C2039（`'parse'` 不是 `std::formatter<...>` 的成员）+ C7595（consteval 调用非常量表达式）
- **根因**：3 处 `ELOGFMT(...)`（yalantinglibs easylog → std::format）直接格式化 `cpptrace::stacktrace` 对象。cpptrace v0.8.3 的 `std::formatter<cpptrace::stacktrace>` **继承**自 `std::formatter<std::string>` 且只覆写 `format`（继承 `parse`）——MSVC 的 C++23 consteval 格式检查器（P2286）拒绝继承来的 `parse`，clang/libstdc++ 则接受。
- **修复**：3 处各追加 `.to_string()`，改为格式化 `std::string`（MSVC 认可的 formatter）：
  ```cpp
  ELOGFMT(FATAL, "Unhandled exception: {}", cpptrace::stacktrace::current().to_string());
  // ...
  ELOGFMT(ERROR, "Failed to initialize context: {} {}", e.what(),
          cpptrace::from_current_exception().to_string());
  // ...
  ELOGFMT(ERROR, "Failed to initialize context: unknown exception: {}",
          cpptrace::from_current_exception().to_string());
  ```
  （`to_string()` 定义于 cpptrace `basic.hpp:167/184`；`from_current_exception()` 返回 `const stacktrace&`。）

### 修复 5：`ipc\ipc.h:30` — `serialize` 缺少 `inline`（链接错误）

- **错误码**：LNK2005（`chromatic::serialize` 重复定义，5 个 TU：binding_types.cc、context.cc、entry.cc、ipc.cc、blink_parse_html_manipulator.cc）
- **根因**：`auto serialize = [](const auto& data){...}` 是头文件中的**命名空间作用域非 inline 变量**——每个包含它的 TU 都会生成一份定义。clang 以可合并 COMDAT 发出所以链接通过，MSVC 严格按 ODR 报重定义。
- **修复**：加 `inline`（C++17 inline variable）：
  ```cpp
  inline auto serialize = [](const auto &data) {
  ```
  （同文件的 `deserialize` 是函数模板，天然无 ODR 问题，不需改。）

### 修复 6：`src\hooks\wait_for_module_load.cc:80` — `static` 与头文件声明冲突（链接错误）

- **错误码**：LNK2019（无法解析的外部符号）+ LNK1120
- **根因**：第二个重载 `wait_for_module(std::string_view, std::function<void(void*)>)` 的**定义**带 `static`（内部链接），但头文件 `wait_for_module_load.h:9-10` 声明为非 static（外部链接），且 `context.cc:118` 跨 TU 调用它 → MSVC 找不到外部符号。
- **修复**：删除定义处的 `static`，与头文件的外部链接声明一致：
  ```cpp
  std::future<std::shared_ptr<blook::Module>>
  wait_for_module(std::string_view module_name,
                  std::function<void(void *)> callback) {
  ```

---

## 9. 构建过程时间线

### 9.1 configure 阶段（依赖安装，共 13 轮）

| 轮次 | 结果 | 关键事件 |
|---|---|---|
| 1–11 | ❌ 各种失败 | 依次解决：GitHub 网络阻断（proxy_pac + codeload + 预放置 zip）、`"SKIP"` 占位哈希、cpp-ipc.lua 缺失（手写）、openssl 的 Perl/NASM/jom-404（强制 nmake）、blook 的 Zydis FetchContent（离线源）、reflect-cpp C3539（手工补丁被重装解包冲掉后，转为规范 `add_patches`）等 |
| 12 | ❌ breeze-js 失败 | QuickJS/breeze-js-runtime 编译成功，但 bindgen 规则 spawn `clang++` → ENOENT |
| 13（首次尝试） | ❌ 无效轮 | 后台命令漏写 `cd /e/Documentss/chromatic`，xmake 在会话目录运行 → "project not found"（教训已记入 §10） |
| **13（重跑）** | ✅ **CONFIG_EXIT=0** | 加入 bindgen 绕过后，全部依赖包安装成功：blook、async_simple、yyjson、enchantum、ctre、cpptrace、cinatra、gtest、reflect-cpp、openssl 1.1.1-w、yalantinglibs、breeze-js |

### 9.2 build 阶段（`xmake b chromatic`）

按编译/链接顺序逐个暴露并修复 §8 的 6 处问题：

1. `[in]` 注记（修复 1）→ 2. `dbgout`（修复 2）→ 3. C2338 Vectorstring（修复 3）→ 4. std::format/cpptrace（修复 4）→ 编译全部通过 → 5. LNK2005 serialize（修复 5）→ 6. LNK2019 wait_for_module（修复 6）→

**最终一轮**：`[100%]: build ok, spent 8.688s`，`BUILD_EXIT=0`，产物落盘于 2026-12-25 19:04（见 §2）。全部 10+ 依赖包与主 DLL 均在 MSVC 14.52 下构建，**未安装 clang/LLVM**。

---

## 10. 重新构建指南

### 10.1 日常增量重建（改源码后）

```bash
cd /e/Documentss/chromatic
"/c/Program Files/xmake/xmake.exe" b chromatic
```

- 增量重建实测约 **9 秒**；
- 产物输出到 `build\windows\x64\release\`。

### 10.2 完整 configure（首次 / xmake.lua 或依赖变更后）

```bash
cd /e/Documentss/chromatic
"/c/Program Files/xmake/xmake.exe" f -y -p windows -a x64 --toolchain=msvc
"/c/Program Files/xmake/xmake.exe" b chromatic
```

### 10.3 必须遵守的注意事项

1. **`f` 命令必须带 `-y`**：后台运行时 xmake 会在「是否安装这些包？」交互提示上永久挂起（曾因此浪费两次 30 分钟等待）；
2. **后台命令必须自带 `cd /e/Documentss/chromatic`**：Bash 会话工作目录不会在后台任务中保持，漏写 cd 会导致 xmake 在错误目录报 "project not found"，且日志写到错误位置、看起来像"没有进展"；
3. **依赖补丁不要直接改包缓存的 source 目录**：xmake 每次重装都会重新解包源码，手工改动会被冲掉（reflect-cpp 曾因此返工）。正确做法：官方仓库包用 `add_patches`，本地 `deps/*.lua` 包在 `on_install` 里用 `io.replace`；
4. 在项目目录外运行 xmake 时，Git Bash 可能自动探测到 mingw 而非 MSVC——始终从项目目录运行或显式 `--toolchain=msvc`；
5. 监控长构建的推荐方式：后台运行并落盘日志 + `echo BUILD_EXIT=$?` 结尾标记，用 `tail -F <log> | grep -aE --line-buffered -i "error|fatal|failed|BUILD_EXIT|linking"` 观察（`-a` 应对 GBK 输出）。

### 10.4 可选：构建 IPC 测试目标

```bash
cd /e/Documentss/chromatic && "/c/Program Files/xmake/xmake.exe" b chromatic_ipc_test
```

（gtest 依赖已安装，本次未构建、未验证。）

---

## 11. 已知限制与注意事项

| # | 事项 | 影响 |
|---|---|---|
| 1 | **MSVC 下配置文件加载被禁用**：上游 `config.cc` 本身以 `#ifdef __llvm__` 区分，MSVC 分支设计上就不支持加载配置文件（修复 2 只是让报错分支可编译） | 运行时以默认配置启动 |
| 2 | `test_serializable_struct.c` 字段类型由 `vector<char>` 改为 `string`（修复 3） | 仅影响编译期自检结构体，运行时 `packet` 协议不受影响 |
| 3 | breeze-js 绑定使用**仓库内预生成文件**，bindgen 被绕过（§7.2） | 若将来修改 `.breezejs.cc` 接口定义，需要 clang++（或手动同步 `.qjs.h`/`.d.ts`）才能重新生成绑定 |
| 4 | reflect-cpp 另有约 10 处 `invoke_result<decltype(auto_fn)>` 同类写法未打补丁 | 本项目未触发；若升级 reflect-cpp 或用到新特性命中 C3539，套用 §7.3 的同一变换 |
| 5 | `chromatic_ipc_test` 目标未构建 | 未验证 IPC 单元测试 |
| 6 | **产物尚未部署/注入** | `chromatic.dll` 需配合注入器注入 QQ NT 等目标进程才能生效；本次任务止于构建 |
| 7 | openssl 走 nmake 单线程 | 如需重装 openssl，预留 20–40 分钟 |
| 8 | 源码为 zip 快照，无 `.git` 历史 | 无法直接 `git pull` 升级；升级需重新下载 zip 并可能重做补丁 |

---

## 12. 附录：所有被修改/新增的文件清单

### 12.1 项目内（`E:\Documentss\chromatic\`）

| 文件 | 操作 | 内容 |
|---|---|---|
| `deps\cpp-ipc.lua` | 新增（手写） | 占位包脚本，使根 xmake.lua 可解析（§7.1） |
| `deps\breeze-js.lua` | 修改 | codeload zip URL、版本 `20250621.3`、真实 sha256、on_install 中 bindgen 绕过、3 处对捆绑 xmake.lua 的 io.replace、on_test c++23（§7.2） |
| `deps\blook.lua` | 修改 | `-DFETCHCONTENT_SOURCE_DIR_ZYDIS` + zycore 头文件拷贝重定向（§7.6） |
| `deps\zydis\`（含 `dependencies\zycore\`） | 新增 | 预组装 Zydis v4.1.0 + zycore `74620ee` |
| `deps\blook\`、`deps\cpp-ipc\` | 新增 | 按钉住提交放置的源码（blook `0345791b`、zasm `edd30ff`） |
| `scripts\ghmirror.lua` | 新增 | xmake 全局 proxy_pac：github.com → gh-proxy.com（§4） |
| `src\hooks\wait_for_module_load.cc` | 修改 | 修复 1（删 `[in]` ×4）+ 修复 6（删 `static`） |
| `src\config.cc` | 修改 | 修复 2（`dbgout` → `std::cerr`） |
| `ipc\ipc.h` | 修改 | 修复 3（`vector<char> c` → `string c`）+ 修复 5（`inline auto serialize`） |
| `src\context.cc` | 修改 | 修复 4（3 处追加 `.to_string()`） |
| `BUILD_REPORT.md` | 新增 | 本报告 |

### 12.2 xmake 全局（`C:\Users\CN173\AppData\Local\.xmake\`）

| 文件 | 操作 | 内容 |
|---|---|---|
| `repositories\xmake-repo\packages\r\reflect-cpp\xmake.lua` | 修改 | `add_patches("0.27.1", "patches/msvc-auto-deduce.patch", "138c69...d743")`（行 29-30）；5 处 on_test c++20→c++23（行 58/169/187/205/223） |
| `repositories\xmake-repo\packages\r\reflect-cpp\patches\msvc-auto-deduce.patch` | 新增 | 改写 `view_t.hpp` 与 `internal/processed_t.hpp` 的 C3539 触发点（§7.3） |
| `repositories\xmake-repo\packages\o\openssl\xmake.lua` | 修改 | on_install("windows")：前置 Perl/NASM PATH、`if false then` 短路 jom 强制 nmake（§7.4） |
| `repositories\xmake-repo\packages\a\async_simple\xmake.lua` | 修改 | zip URL 前置 + 真实 sha256（§7.5） |
| `repositories\xmake-repo\packages\c\cinatra\xmake.lua` | 修改 | 同上 |
| `repositories\xmake-repo\packages\y\yalantinglibs\xmake.lua` | 修改 | 同上 |
| `cache\packages\2612\...` | 新增 | 预放置的各源码 zip（双命名），覆盖 breeze-js、async_simple、cinatra、yalantinglibs 等 |
| 全局配置 `proxy_pac` | 修改 | 指向 `E:/Documentss/chromatic/scripts/ghmirror.lua` |

---

*报告生成于 2026-12-26，基于 2026-12-25 的实际构建过程与产物核实（文件大小、PE 头、xmake 版本均为写入时实测值）。*
