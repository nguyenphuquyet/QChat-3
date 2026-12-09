"use client";

/**
 * User administration.
 *
 * The screen lists accounts with the legacy `page`/`q` query, shows one account
 * with its sessions, counts and wallet, and exposes the three privileged
 * actions the API guards:
 *
 * - lock/unlock, and revoke every live session when locking;
 * - change role or management sections (full admin only, never self);
 * - delete the account permanently (full admin only, never self, never the
 *   last administrator).
 *
 * Those rules are enforced by the API; the UI mirrors them so an operator does
 * not see a button that can only fail.
 */

import {
  DeleteOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Drawer,
  Form,
  Input,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useState } from "react";

import {
  ADMIN_SECTIONS,
  formatDate,
  formatMoney,
  legacy,
  message,
  params,
  SECTION_LABEL,
  useLoad,
  type SectionId,
  type Session,
  type UserDetail,
  type UserRow,
} from "./api";
import {
  ErrorAlert,
  KeyValue,
  LoadingBlock,
  PanelTitle,
} from "./ui";

type Page = {
  items: UserRow[];
  total: number;
  page: number;
  pageSize: number;
};

export function UsersPanel({
  session,
  notify,
}: {
  session: Session;
  notify: (text: string, tone?: "ok" | "error") => void;
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<UserRow | null>(null);

  const list = useLoad(
    () =>
      legacy<Page>(
        `users${params({ page, q: query.length > 0 ? query : undefined })}`,
      ),
    [page, query],
  );

  const detail = useLoad<UserDetail | null>(
    () =>
      selected
        ? legacy<UserDetail>(`users/${selected.id}`)
        : Promise.resolve(null),
    [selected?.id],
  );

  async function patch(target: UserRow, body: Record<string, unknown>) {
    try {
      await legacy(`users/${target.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      notify("Đã cập nhật tài khoản.");
      detail.reload();
      list.reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  async function revokeSessions(target: UserRow) {
    try {
      const result = await legacy<{ revoked: number }>(
        `users/${target.id}/sessions`,
        { method: "POST" },
      );
      notify(`Đã thu hồi ${result.revoked} phiên.`);
      detail.reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  async function remove(target: UserRow) {
    try {
      await legacy(`users/${target.id}`, { method: "DELETE" });
      notify(`Đã xoá ${target.qchatId}.`);
      setSelected(null);
      list.reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const columns: ColumnsType<UserRow> = [
    {
      title: "Tài khoản",
      key: "user",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{row.nickname || "—"}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.qchatId} · {row.email}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Vai trò",
      dataIndex: "role",
      width: 180,
      render: (_, row) => (
        <Space wrap size={4}>
          <Tag color={row.role === "ADMIN" ? "geekblue" : "default"}>
            {row.role}
          </Tag>
          {row.adminPermissions.length > 0 ? (
            <Tag color="cyan">{row.adminPermissions.length} quyền</Tag>
          ) : null}
        </Space>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "disabled",
      width: 130,
      render: (disabled: boolean) =>
        disabled ? <Tag color="red">Đã khoá</Tag> : <Tag color="green">Hoạt động</Tag>,
    },
    {
      title: "Tạo lúc",
      dataIndex: "createdAt",
      width: 180,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 90,
      render: (_, row) => (
        <Button size="small" onClick={() => setSelected(row)}>
          Xem
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <PanelTitle
          title="Người dùng"
          hint="Tìm theo QChat ID, biệt danh hoặc email."
          extra={
            <Input.Search
              allowClear
              value={search}
              placeholder="qchatId, tên, email"
              style={{ width: 280 }}
              onChange={(event) => setSearch(event.target.value)}
              onSearch={(value) => {
                setPage(1);
                setQuery(value.trim());
              }}
            />
          }
        />
        {list.error ? (
          <ErrorAlert error={list.error} onRetry={list.reload} />
        ) : null}
        <Table<UserRow>
          rowKey="id"
          size="middle"
          loading={list.loading && !list.data}
          scroll={{ x: "max-content" }}
          columns={columns}
          dataSource={list.data?.items ?? []}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.total ?? 0,
            showSizeChanger: false,
            onChange: setPage,
          }}
        />
      </Card>

      <Drawer
        open={selected !== null}
        width={560}
        onClose={() => setSelected(null)}
        title={
          <Space>
            <TeamOutlined />
            {selected?.nickname || selected?.qchatId || "Tài khoản"}
          </Space>
        }
        destroyOnHidden
      >
        {detail.loading && !detail.data ? <LoadingBlock /> : null}
        {detail.error ? (
          <ErrorAlert error={detail.error} onRetry={detail.reload} />
        ) : null}
        {detail.data ? (
          <UserBody
            detail={detail.data}
            session={session}
            onPatch={patch}
            onRevoke={revokeSessions}
            onDelete={remove}
            onReload={detail.reload}
          />
        ) : null}
      </Drawer>
    </Space>
  );
}

function UserBody({
  detail,
  session,
  onPatch,
  onRevoke,
  onDelete,
  onReload,
}: {
  detail: UserDetail;
  session: Session;
  onPatch: (target: UserRow, body: Record<string, unknown>) => Promise<void>;
  onRevoke: (target: UserRow) => Promise<void>;
  onDelete: (target: UserRow) => Promise<void>;
  onReload: () => void;
}) {
  const user = detail.user;
  const [role, setRole] = useState(user.role);
  const [permissions, setPermissions] = useState<string[]>(
    user.adminPermissions,
  );
  const [saving, setSaving] = useState(false);
  const self = user.id === session.userId;

  useEffect(() => {
    setRole(user.role);
    setPermissions(user.adminPermissions);
  }, [user.id, user.role, user.adminPermissions]);

  async function save() {
    setSaving(true);
    try {
      await onPatch(user, { role, adminPermissions: permissions });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Descriptions size="small" column={1} bordered>
        <Descriptions.Item label="QChat ID">{user.qchatId}</Descriptions.Item>
        <Descriptions.Item label="Email">{user.email}</Descriptions.Item>
        <Descriptions.Item label="Vai trò">
          <Tag color={user.role === "ADMIN" ? "geekblue" : "default"}>
            {user.role}
          </Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Quyền quản trị">
          {user.adminPermissions.length > 0
            ? user.adminPermissions.join(", ")
            : "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Tạo lúc">
          {formatDate(user.createdAt)}
        </Descriptions.Item>
        <Descriptions.Item label="Ví">
          {detail.wallet
            ? `${formatMoney(detail.wallet.balance)} · bonus ${
                detail.wallet.bonusGranted ? "đã nhận" : "chưa nhận"
              }`
            : "—"}
        </Descriptions.Item>
      </Descriptions>

      <Row gutter={[12, 12]}>
        <Col span={8}>
          <Card size="small">
            <KeyValue label="Tin nhắn">{detail.counts.messages}</KeyValue>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <KeyValue label="Khoảnh khắc">{detail.counts.moments}</KeyValue>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <KeyValue label="Hội thoại">{detail.counts.conversations}</KeyValue>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <KeyValue label="Mini App">{detail.counts.miniApps}</KeyValue>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <KeyValue label="Media">{detail.counts.media}</KeyValue>
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small">
            <KeyValue label="Bị báo cáo">{detail.counts.reports}</KeyValue>
          </Card>
        </Col>
      </Row>

      <Card size="small" title="Trạng thái đăng nhập">
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Space
            style={{ width: "100%", justifyContent: "space-between" }}
          >
            <div>
              <Typography.Text strong>Khoá tài khoản</Typography.Text>
              <br />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Khoá sẽ thu hồi mọi phiên đang hoạt động.
              </Typography.Text>
            </div>
            <Switch
              checked={user.disabled}
              disabled={self}
              onChange={(checked) => void onPatch(user, { disabled: checked })}
            />
          </Space>
          <Space wrap>
            <Popconfirm
              title="Thu hồi mọi phiên đang hoạt động?"
              onConfirm={() => void onRevoke(user)}
            >
              <Button>Thu hồi phiên</Button>
            </Popconfirm>
            <Button onClick={onReload}>Làm mới</Button>
          </Space>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {detail.sessions.length} phiên đang hoạt động gần nhất.
          </Typography.Text>
          {detail.sessions.map((entry) => (
            <div
              key={entry.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                fontSize: 12,
              }}
            >
              <span>{entry.deviceName || "Thiết bị"}</span>
              <span style={{ color: "#8c8c8c" }}>
                {formatDate(entry.createdAt)}
              </span>
            </div>
          ))}
        </Space>
      </Card>

      {session.fullAdmin ? (
        <Card size="small" title="Quyền quản trị">
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Form layout="vertical" style={{ marginBottom: 0 }}>
              <Form.Item label="Vai trò" style={{ marginBottom: 12 }}>
                <Select
                  value={role}
                  disabled={self}
                  onChange={setRole}
                  options={[
                    { value: "USER", label: "USER" },
                    { value: "ADMIN", label: "ADMIN" },
                  ]}
                />
              </Form.Item>
              <Form.Item
                label="Mục được quản lý"
                style={{ marginBottom: 12 }}
                extra="ADMIN có toàn quyền; USER chỉ dùng các mục được chọn."
              >
                <Checkbox.Group
                  value={permissions}
                  disabled={self}
                  onChange={(values) => setPermissions(values as string[])}
                >
                  <Space direction="vertical" size={4}>
                    {ADMIN_SECTIONS.map((section: SectionId) => (
                      <Checkbox key={section} value={section}>
                        {SECTION_LABEL[section]}{" "}
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                          ({section})
                        </Typography.Text>
                      </Checkbox>
                    ))}
                  </Space>
                </Checkbox.Group>
              </Form.Item>
            </Form>
            <Space>
              <Button
                type="primary"
                icon={<SafetyCertificateOutlined />}
                loading={saving}
                disabled={self}
                onClick={() => void save()}
              >
                Lưu quyền
              </Button>
              <Popconfirm
                title={`Xoá vĩnh viễn ${user.qchatId}?`}
                description="Media, tin nhắn và dữ liệu liên quan sẽ bị xoá."
                okButtonProps={{ danger: true }}
                onConfirm={() => void onDelete(user)}
              >
                <Button danger icon={<DeleteOutlined />} disabled={self}>
                  Xoá tài khoản
                </Button>
              </Popconfirm>
            </Space>
          </Space>
        </Card>
      ) : (
        <Typography.Text type="secondary">
          Chỉ quản trị viên đầy đủ mới đổi được vai trò, quyền và xoá tài khoản.
        </Typography.Text>
      )}
    </Space>
  );
}
