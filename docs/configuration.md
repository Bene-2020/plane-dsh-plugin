# Configuration

[简体中文](#简体中文)

## DSH profile configuration

The bundle contributes a loader row with the id `plane-dsh-plugin`. Override that row from the profile's own `cordis.patch.yml`; profile patches are applied after bundle defaults.

```yaml
- insert:
    - id: plane-dsh-plugin
      name: plane-dsh-plugin
      inject:
        - credentials
        - tools
      config:
        workspaceSlug: your-workspace-slug
        planeBaseUrl: https://api.plane.so
        planeMode: sdk
        dbPath: ~/.dsh/plugins/ambient-project/ambient.sqlite
        pollIntervalMs: 5000
        autoCaptureDefault: true
```

| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `workspaceSlug` | Yes | none | Plane workspace used for project discovery. |
| `planeBaseUrl` | No | `https://api.plane.so` | Plane API origin. Use the API origin of a self-hosted Plane deployment when applicable. |
| `planeMode` | No | `sdk` | `sdk` uses the real Plane API; `fake` is for local development and tests. |
| `dbPath` | No | `~/.dsh/plugins/ambient-project/ambient.sqlite` | SQLite database for bindings, cache, audit state, and the outbox. |
| `pollIntervalMs` | No | `5000` | Background outbox polling interval in milliseconds. |
| `autoCaptureDefault` | No | `true` | Default capture setting for newly bound project contexts. |

## Credentials

The plugin resolves the credential reference `PLANE_API_KEY` at operation time. Put the value in the DSH credential provider:

```yaml
# $DSH_HOME/.credentials.yaml
PLANE_API_KEY: "your-plane-api-key"
```

An inherited `PLANE_API_KEY` environment variable takes precedence over the managed file. Do not put the key in Git, a profile patch, or the plugin database.

## Verify the composed configuration

```sh
dsh --profile default --dump-config
```

Look for a final `plane-dsh-plugin` row with your workspace slug. Then start DSH with the same profile.

## Troubleshooting

### `PLANE_API_KEY is required`

The credential provider could not resolve `PLANE_API_KEY`. Check `$DSH_HOME/.credentials.yaml`, the process environment, and whether the profile includes the standard DSH credentials bundle.

### The workspace contains no projects

Confirm `workspaceSlug`, the API base URL, and that the Plane key can access the workspace.

### GitHub installation fails during `prepare`

pnpm 10 blocks dependency build scripts until explicitly allowed. Add `plane-dsh-plugin: true` under `allowBuilds` in the profile's `pnpm-workspace.yaml`, then repeat the install. Pin a trusted commit.

### The panel has no project

Project contexts are created when a working directory is bound. Let the agent run the binding flow, or use the exposed binding tools. Reopen the floating panel to refresh its project list.

---

## 简体中文

插件 bundle 会插入 ID 为 `plane-dsh-plugin` 的 loader 行。请在 profile 自己的 `cordis.patch.yml` 中覆盖这一行；profile 配置的优先级高于 bundle 默认值。

主要配置项：

- `workspaceSlug`：必填，Plane workspace slug。
- `planeBaseUrl`：默认 `https://api.plane.so`；自托管 Plane 请填写对应 API 地址。
- `planeMode`：默认 `sdk`；`fake` 仅用于本地开发和测试。
- `dbPath`：本地 SQLite 路径。
- `pollIntervalMs`：Outbox 后台轮询间隔，默认 5000ms。
- `autoCaptureDefault`：新绑定项目是否默认自动采集，默认开启。

Plane Key 必须写入 `$DSH_HOME/.credentials.yaml` 的 `PLANE_API_KEY`，不要写入 Git、profile patch 或插件数据库。可用 `dsh --profile default --dump-config` 检查最终合成配置。
