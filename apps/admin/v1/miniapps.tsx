"use client";

/**
 * Mini App operations: the app registry, the developer API keys and the crash
 * inbox.
 *
 * Every mutation needs a reason, stored on the row so the developer sees why an
 * app was suspended or a key revoked. The reads are operator-only and scoped to
 * the `miniapps` section by the API; the UI hides the actions that cannot work
 * (suspend is only valid for a published app, revoke is final).
 */

import {
  BugOutlined,
  KeyOutlined,
  PauseCircleOutlined,
  StopOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Descriptions,
  DescriptionsProps,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useState } from "react";

import {
  formatDate,
  message,
  params,
  short,
  v1,
  type AdminApp,
  type AdminKey,
  type CrashList,
  type CrashReport,
  type Page,
} from "./api";
import {
  EmptyBlock,
  ErrorAlert,
  LoadingBlock,
  PanelTitle,
  PreBlock,
  ReasonModal,
  StatusTag,
} from "./ui";

type Notify = (text: string, tone?: "ok" | "error") => void;

function offsetPagination(
  total: number,
  limit: number,
  offset: number,
  onOffset: (value: number) => void,
) {
  return {
    current: Math.floor(offset / limit) + 1,
    pageSize: limit,
    total,
    showSizeChanger: false,
    onChange: (page: number) => onOffset((page - 1) * limit),
  };
}

/* ------------------------------------------------------------------ *
 * Apps
 * ------------------------------------------------------------------ */

type AppAction = { kind: "suspend" | "revoke"; app: AdminApp };

export function AppsPanel({ notify }: { notify: Notify }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [action, setAction] = useState<AppAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const limit = 25;

  const [data, setData] = useState<Page<AdminApp> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError("");
    try {
      setData(
        await v1<Page<AdminApp>>(
          `admin/apps${params({ query, status, limit, offset })}`,
        ),
      );
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // The filter values are the dependencies; `load` closes over them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, offset, reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  async function perform(reason: string) {
    if (!action) return;
    setBusy(true);
    try {
      await v1(
        `admin/apps/${encodeURIComponent(action.app.appId)}/${action.kind}`,
        { method: "POST", body: JSON.stringify({ reason }) },
      );
      notify(
        action.kind === "suspend"
          ? `${action.app.appId} đã bị tạm ngưng.`
          : `${action.app.appId} đã bị thu hồi. Không thể hoàn tác.`,
      );
      setAction(null);
      await load();
    } catch (cause) {
      notify(message(cause), "error");
    } finally {
      setBusy(false);
    }
  }
  const columns: ColumnsType<AdminApp> = [
    {
      title: "Ứng dụng",
      key: "app",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{row.name}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.appId}
          </Typography.Text>
          {row.statusReason ? (
            <Typography.Text type="warning" style={{ fontSize: 11 }}>
              {row.statusReason}
            </Typography.Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: "Nhà phát triển",
      dataIndex: "developerName",
      width: 180,
      render: (value: string) => value || "—",
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      width: 130,
      render: (value: string) => <StatusTag status={value} />,
    },
    {
      title: "Phiên bản",
      dataIndex: "currentVersion",
      width: 110,
      render: (value: string | null) => value || "—",
    },
    {
      title: "Cập nhật",
      dataIndex: "updatedAt",
      width: 170,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 210,
      render: (_, row) => (
        <Space size={4}>
          <Button
            size="small"
            icon={<PauseCircleOutlined />}
            disabled={row.status !== "PUBLISHED"}
            title={
              row.status === "PUBLISHED"
                ? "Tạm ngưng ứng dụng"
                : "Chỉ ứng dụng đã phát hành mới tạm ngưng được"
            }
            onClick={() => setAction({ kind: "suspend", app: row })}
          >
            Tạm ngưng
          </Button>
          <Button
            size="small"
            danger
            icon={<StopOutlined />}
            disabled={row.status === "REVOKED"}
            title={
              row.status === "REVOKED"
                ? "Đã thu hồi"
                : "Thu hồi vĩnh viễn"
            }
            onClick={() => setAction({ kind: "revoke", app: row })}
          >
            Thu hồi
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Card>
      <PanelTitle
        title="Ứng dụng Mini App"
        hint="Tìm theo appId, tên hoặc nhà phát triển, rồi tạm ngưng hoặc thu hồi."
        extra={
          <>
            <Input.Search
              allowClear
              value={search}
              placeholder="appId, tên, nhà phát triển"
              style={{ width: 280 }}
              onChange={(event) => setSearch(event.target.value)}
              onSearch={(value) => {
                setOffset(0);
                setQuery(value.trim());
                reload();
              }}
            />
            <Select
              value={status}
              style={{ width: 160 }}
              onChange={(value) => {
                setStatus(value);
                setOffset(0);
              }}
              options={[
                { value: "", label: "Mọi trạng thái" },
                { value: "DRAFT", label: "DRAFT" },
                { value: "PUBLISHED", label: "PUBLISHED" },
                { value: "SUSPENDED", label: "SUSPENDED" },
                { value: "REVOKED", label: "REVOKED" },
              ]}
            />
            <Button onClick={reload}>Làm mới</Button>
          </>
        }
      />
      {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
      <Table<AdminApp>
        rowKey="appId"
        size="middle"
        loading={loading && !data}
        scroll={{ x: "max-content" }}
        columns={columns}
        dataSource={data?.items ?? []}
        locale={{ emptyText: <EmptyBlock text="Không có ứng dụng nào khớp." /> }}
        pagination={offsetPagination(
          data?.total ?? 0,
          limit,
          offset,
          (value) => {
            setOffset(value);
          },
        )}
      />

      <ReasonModal
        open={action !== null}
        title={
          action
            ? action.kind === "suspend"
              ? `Tạm ngưng ${action.app.appId}?`
              : `Thu hồi ${action.app.appId}?`
            : ""
        }
        hint={
          action?.kind === "suspend"
            ? "Ứng dụng ngừng phát hành cho tới khi được đăng lại. Nhà phát triển thấy lý do này."
            : "Thu hồi là vĩnh viễn: ứng dụng không thể phát hành lại hay phục hồi. Nhà phát triển thấy lý do này."
        }
        confirmLabel={
          action?.kind === "suspend" ? "Tạm ngưng" : "Thu hồi"
        }
        onCancel={() => setAction(null)}
        onConfirm={perform}
      />
      {busy ? <LoadingBlock label="Đang xử lý…" /> : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 * Developer API keys
 * ------------------------------------------------------------------ */

export function KeysPanel({ notify }: { notify: Notify }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [target, setTarget] = useState<AdminKey | null>(null);
  const [data, setData] = useState<Page<AdminKey> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const limit = 25;

  async function load() {
    setLoading(true);
    setError("");
    try {
      setData(
        await v1<Page<AdminKey>>(
          `admin/keys${params({ query, status, limit, offset })}`,
        ),
      );
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, offset, reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  async function perform(reason: string) {
    if (!target) return;
    try {
      await v1(`admin/keys/${target.id}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      notify(`Đã thu hồi khoá ${target.prefix}.`);
      setTarget(null);
      await load();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const columns: ColumnsType<AdminKey> = [
    {
      title: "Khoá",
      key: "key",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{row.name}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            <code>{row.prefix}</code>
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Nhà phát triển",
      key: "developer",
      width: 200,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <span>{row.developerName || "—"}</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.ownerName || "—"}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Phạm vi",
      dataIndex: "scopes",
      width: 200,
      render: (scopes: string[]) => (
        <Space size={[4, 4]} wrap>
          {scopes.length === 0 ? (
            <Typography.Text type="secondary">—</Typography.Text>
          ) : (
            scopes.map((scope) => (
              <Tag key={scope} color="blue">
                {scope}
              </Tag>
            ))
          )}
        </Space>
      ),
    },
    {
      title: "Dùng lần cuối",
      dataIndex: "lastUsedAt",
      width: 170,
      render: (value: string | null) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "Trạng thái",
      key: "state",
      width: 170,
      render: (_, row) =>
        row.revokedAt ? (
          <Space direction="vertical" size={0}>
            <Tag color="red">REVOKED</Tag>
            {row.revokeReason ? (
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                {row.revokeReason}
              </Typography.Text>
            ) : null}
          </Space>
        ) : (
          <Tag color="green">ACTIVE</Tag>
        ),
    },
    {
      title: "",
      key: "actions",
      width: 110,
      render: (_, row) => (
        <Button
          size="small"
          danger
          icon={<KeyOutlined />}
          disabled={row.revokedAt !== null}
          onClick={() => setTarget(row)}
        >
          Thu hồi
        </Button>
      ),
    },
  ];

  return (
    <Card>
      <PanelTitle
        title="Khoá API nhà phát triển"
        hint="Khoá chỉ hiện phần prefix. Khoá bị thu hồi ngừng xác thực ngay lập tức."
        extra={
          <>
            <Input.Search
              allowClear
              value={search}
              placeholder="tên, prefix, nhà phát triển"
              style={{ width: 260 }}
              onChange={(event) => setSearch(event.target.value)}
              onSearch={(value) => {
                setOffset(0);
                setQuery(value.trim());
                reload();
              }}
            />
            <Select
              value={status}
              style={{ width: 150 }}
              onChange={(value) => {
                setStatus(value);
                setOffset(0);
              }}
              options={[
                { value: "", label: "Mọi trạng thái" },
                { value: "ACTIVE", label: "ACTIVE" },
                { value: "REVOKED", label: "REVOKED" },
              ]}
            />
            <Button onClick={reload}>Làm mới</Button>
          </>
        }
      />
      {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
      <Table<AdminKey>
        rowKey="id"
        size="middle"
        loading={loading && !data}
        scroll={{ x: "max-content" }}
        columns={columns}
        dataSource={data?.items ?? []}
        locale={{ emptyText: <EmptyBlock text="Không có khoá nào khớp." /> }}
        pagination={offsetPagination(
          data?.total ?? 0,
          limit,
          offset,
          (value) => {
            setOffset(value);
          },
        )}
      />

      <ReasonModal
        open={target !== null}
        title={target ? `Thu hồi ${target.prefix}?` : ""}
        hint="Mọi bản dựng hoặc lần tải lên còn dùng khoá này sẽ dừng ngay. Không thể hoàn tác."
        confirmLabel="Thu hồi khoá"
        onCancel={() => setTarget(null)}
        onConfirm={perform}
      />
    </Card>
  );
}

/* ------------------------------------------------------------------ *
 * Crashes
 * ------------------------------------------------------------------ */

export function CrashesPanel() {
  const [days, setDays] = useState("30");
  const [appId, setAppId] = useState("");
  const [appFilter, setAppFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [list, setList] = useState<CrashList | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<CrashReport | null>(null);
  const [detailError, setDetailError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  async function load() {
    setLoading(true);
    setError("");
    try {
      setList(
        await v1<CrashList>(
          `admin/crashes${params({ days, appId: appFilter, limit: 50 })}`,
        ),
      );
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, appFilter, reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  async function open(id: string) {
    setSelected(id);
    setDetail(null);
    setDetailError("");
    try {
      setDetail(await v1<CrashReport>(`admin/crashes/${id}`));
    } catch (cause) {
      setDetailError(message(cause));
    }
  }

  const detailItems: DescriptionsProps["items"] = detail
    ? [
        { key: "app", label: "Ứng dụng", children: detail.appId },
        { key: "version", label: "Phiên bản", children: detail.version || "—" },
        { key: "platform", label: "Nền tảng", children: detail.platform || "—" },
        { key: "time", label: "Thời gian", children: formatDate(detail.createdAt) },
        { key: "fingerprint", label: "Fingerprint", children: short(detail.fingerprint, 24) },
        { key: "id", label: "Mã báo cáo", children: detail.id },
      ]
    : [];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <PanelTitle
          title="Báo cáo lỗi"
          hint="Nhóm theo ứng dụng và fingerprint. Mở một nhóm để xem stack mới nhất."
          extra={
            <>
              <Select
                value={days}
                style={{ width: 150 }}
                onChange={(value) => {
                  setDays(value);
                  setSelected(null);
                }}
                options={[
                  { value: "1", label: "24 giờ qua" },
                  { value: "7", label: "7 ngày qua" },
                  { value: "30", label: "30 ngày qua" },
                  { value: "90", label: "90 ngày qua" },
                ]}
              />
              <Input
                allowClear
                value={appId}
                placeholder="appId, ví dụ acme.notes"
                style={{ width: 220 }}
                onChange={(event) => setAppId(event.target.value)}
                onPressEnter={() => {
                  setAppFilter(appId.trim());
                  setSelected(null);
                }}
              />
              <Button
                type="primary"
                onClick={() => {
                  setAppFilter(appId.trim());
                  setSelected(null);
                  reload();
                }}
              >
                Lọc
              </Button>
              <Button onClick={reload}>Làm mới</Button>
            </>
          }
        />
        {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
        {loading && !list ? <LoadingBlock /> : null}
        {list ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {list.total} báo cáo từ {formatDate(list.since)}
          </Typography.Text>
        ) : null}
        {list && list.groups.length === 0 ? (
          <EmptyBlock text="Không có lỗi trong khoảng thời gian này." />
        ) : null}
        {list && list.groups.length > 0 ? (
          <Table
            rowKey={(row) => `${row.appId}:${row.fingerprint}`}
            size="middle"
            scroll={{ x: "max-content" }}
            style={{ marginTop: 12 }}
            pagination={{ pageSize: 20, showSizeChanger: false }}
            dataSource={list.groups}
            onRow={(row) => ({
              onClick: () => void open(row.latestId),
              style: { cursor: "pointer" },
            })}
            columns={[
              {
                title: "Lỗi",
                key: "message",
                render: (_, row) => (
                  <Space direction="vertical" size={0}>
                    <Typography.Text strong>
                      {row.message || "(không có thông điệp)"}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {row.appId} · v{row.latestVersion || "?"} ·{" "}
                      {row.platform || "không rõ"} · lần cuối{" "}
                      {formatDate(row.lastSeenAt)}
                    </Typography.Text>
                  </Space>
                ),
              },
              {
                title: "Số lần",
                dataIndex: "count",
                width: 100,
                render: (value: number) => <Tag color="orange">{value}×</Tag>,
              },
              {
                title: "",
                key: "open",
                width: 110,
                render: (_, row) => (
                  <Button
                    size="small"
                    icon={<BugOutlined />}
                    onClick={(event) => {
                      event.stopPropagation();
                      void open(row.latestId);
                    }}
                  >
                    Xem stack
                  </Button>
                ),
              },
            ]}
          />
        ) : null}
      </Card>

      {selected ? (
        <Card>
          {detailError ? (
            <ErrorAlert error={detailError} onRetry={() => void open(selected)} />
          ) : null}
          {!detail && !detailError ? <LoadingBlock /> : null}
          {detail ? (
            <Space direction="vertical" size={16} style={{ width: "100%" }}>
              <PanelTitle
                title={detail.message || "Báo cáo lỗi"}
                extra={
                  <Button onClick={() => setSelected(null)}>Đóng</Button>
                }
              />
              <Descriptions size="small" column={2} items={detailItems} />
              <PreBlock>{detail.stack || "(không có stack)"}</PreBlock>
            </Space>
          ) : null}
        </Card>
      ) : null}
    </Space>
  );
}
