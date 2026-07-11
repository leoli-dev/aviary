# macos-tts-hub

Apple Silicon Mac 上的本地 TTS 引擎统一管理台。
[English →](README.md)

一个 hub 进程(FastAPI 管理面 + WebUI,`:5050`)监督多个引擎 worker 进程,
每个引擎跑在自己独立的 uv venv 里——因为这些引擎的 Python 依赖互不兼容。
每个 worker 都讲同一套 OpenAI 风格 HTTP 契约(`POST /v1/audio/speech`、
`POST /clone`、`GET /capabilities`),外加可选的历史方言接口,端口固定。

## 引擎(全部已实现并验证)

RTF 为本机实测(Apple Silicon,128 GB);每个引擎的产物都做过 whisper
转写回验(转写与输入文本吻合)。

| 引擎 | 端口 | 后端 | 音色方式 | RTF |
|---|---|---|---|---|
| VoxCPM2 | 5077 | mlx-audio 8-bit | 描述音色(instruct)+ 克隆 | ~0.44 |
| MOSS-TTS-Nano | 5075 | mlx-audio | 克隆(另有 `/api/generate` 旧方言) | ~1.5 |
| MeloTTS | 5065 | PyTorch CPU(Py3.11) | 固定预置(中文混读、英文口音) | ~0.48 |
| Qwen3-TTS 1.7B Base | 5051 | mlx-audio 8-bit | 默认音色 + 3 秒克隆(需转录) | 热 ~0.24 |
| IndexTTS2 | 5052 | solar2ain/mlx-indextts + 8-bit MLX 权重 | 克隆 + 8 种情绪控制 | ~1.4 |
| GPT-SoVITS v2ProPlus | 5053 | 官方 api_v2.py 子进程(Py3.10,CPU) | 克隆(微调离线做) | ~0.39 |
| F5-TTS | 5054 | f5-tts-mlx | 克隆(需转录) | ~0.54 |
| fake | 5099 | 无 | 测试音;打通整条管线用 | — |

备注:mlx-audio 的 IndexTTS 1.5 移植会吞词(转写验证实锤),所以 IndexTTS2
换用专用运行时。CosyVoice 和 ChatTTS 评估后放弃,继续留在 Windows 机器上。

## 运行

```bash
cd hub && uv run tts-hub          # WebUI + API 在 http://localhost:5050
```

worker 首次启动时自动建 venv(`uv sync` + manifest 里的 `install.post`
步骤),首次加载时自动下载模型权重。引擎默认处于停止状态;在引擎面板
手动启动,或者直接提交一次生成——hub 会自动拉起引擎(懒启动)。空闲
超过 `idle_unload_min`(默认 30 分钟)的引擎自动卸载,保护统一内存。

## 配置是怎么组织的(两层)

**第一层——引擎默认值:`engines/<id>/engine.toml`。** 每个引擎自带一份
清单,声明它的端口、Python 版本、后端、适配器模块、是否自启、空闲卸载
时长、安装步骤:

```toml
[engine]
name = "melotts"
title = "MeloTTS"
port = 5065
backend = "pytorch-cpu"
python = "3.11"
module = "adapter:MeloEngine"     # 引擎目录下 adapter.py 里的类
autostart = false
idle_unload_min = 30              # 空闲多少分钟自动卸载;0 = 常驻

[install]                          # 首次启动时的一次性步骤
brew = ["mecab"]                   # 提示性(需要你自己确认已装)
post = ["python -m unidic download"]   # 在新建的 venv 里执行
```

模型选择是引擎自己的事,通过适配器读取的环境变量指定(如
`VOXCPM_MODEL`、`QWEN3_TTS_MODEL`、`INDEXTTS_MODEL`、`F5_MODEL`、
`MOSS_MODEL`、`MELO_LANG`)——见各引擎 `adapter.py` 文件头。

**第二层——你的覆盖:仓库根目录的 `config.toml`。** 由设置页写入(也可
手改)。存 hub 级设置 + 对引擎清单默认值的覆盖——所以在你真正覆盖什么
之前,它看起来很小是正常的:

```toml
[hub]
host = "0.0.0.0"        # 0.0.0.0 = 局域网可访问(iPhone)
port = 5050

[engines.melotts]
port = 5066             # 覆盖清单里的端口
autostart = true
idle_unload_min = 0     # 常驻不卸载
env = { MELO_LANG = "ZH" }   # 给 worker 的额外环境变量(如模型变体)
```

优先级:`config.toml` 覆盖 > `engine.toml` 默认。对运行中引擎的覆盖在
它下次启动时生效。

## 添加引擎

新建 `engines/<name>/` 目录,放三个文件(照抄 `engines/fake/` 模板):

1. `engine.toml` —— 上面那份清单;
2. `pyproject.toml` —— 引擎自己的依赖 + 共享 SDK:

   ```toml
   [project]
   name = "tts-engine-myengine"
   requires-python = ">=3.12"
   dependencies = ["some-tts-lib", "tts-hub-sdk"]

   [tool.uv.sources]
   tts-hub-sdk = { path = "../../sdk", editable = true }
   ```

3. `adapter.py` —— 一个类,带 `capabilities` 字典、`load()`、
   `synthesize(text, params, ref_audio=None, ref_text=None)`(返回
   `(波形, 采样率)`)。`capabilities` 声明音色方式、参数 schema、语言、
   格式——WebUI 的表单完全由它渲染,前端永远零改动。

然后在 WebUI:设置 → 重新扫描引擎(或重启 hub)。首次启动会自动建
venv、跑 `install.post`、下载权重。

## 删除引擎

先停止,删掉(或移走)`engines/<name>/` 目录,再重新扫描。`config.toml`
里它的覆盖段(如有)可一并删除。

## WebUI

五个页面——引擎面板(引擎卡片:状态灯、内存、RTF、启停、SSE 实时日志)、
生成工作台(capabilities 驱动的动态表单、波形播放器、下载、多引擎 A/B
对比)、参考音(克隆用语音库:上传、体检、试听、按 id 复用)、历史、
设置(config.toml 读写 + 引擎重扫)。长文本生成走后台任务
(`202 + job id`、SSE 进度、可取消、hub 侧自动分块)。桌面 + 手机自适应,
跟随系统深浅色并可手动锁定。

技术栈(免构建):FastAPI + sse-starlette;Preact 10 + htm + signals
(vendored ESM);Pico.css v2(conditional)+ custom properties;
wavesurfer.js v7。音频一律 `FileResponse`(Safari 需要 Range/206);
SSE 永不过 gzip。

## 目录结构

```
hub/        FastAPI 管理面 + 静态 WebUI(Py3.12)
sdk/        tts_hub_sdk —— worker 公共层:统一 HTTP 契约、参数宽松解析、
            wav/mp3 编码、单线程推理执行器、孤儿进程自杀
engines/    每引擎一个目录:engine.toml + pyproject + adapter.py
config.toml hub 设置 + 每引擎覆盖(见"配置是怎么组织的")
data/       运行时数据(git 忽略):音频、参考音、日志、hub.db
```

客户端:[audio-book-maker](https://github.com/leoli-dev) 的 provider 指向
与 Windows 机器时代相同的端口——零改动迁移。MOSS worker 保留旧的
multipart `/api/generate`(base64 JSON)方言。

设计与决策历史见私有 devlog(`project-devlog/projects/macos-tts-hub/`)。
