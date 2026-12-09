"use client";

/**
 * The public landing page links and the registered push devices.
 *
 * Both are small screens with one job:
 *
 * - `/admin/legacy/links` reads the five platforms from PostgreSQL and
 *   `PATCH links/:platform` upserts one. The API validates the URL shape, so
 *   the form only has to show the current value and submit it.
 * - `/admin/legacy/devices` lists the installations that registered for push,
 *   and `POST devices/:id/test` sends one notification to that token. A test
 *   only works when the push provider is configured; the API says so.
 */

import {
  LinkOutlined,
  MobileOutlined,
  NotificationOutlined,
  SaveOutlined,
  SendOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  Row,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useState } from "react";

import {
  legacy,
  message,
  type DeviceList,
  type DeviceRow,
  type SiteLinkRow,
} from "./api";
import {
  EmptyBlock,
  ErrorAlert,
  LoadingBlock,
  PanelTitle,
} from "./ui";

type Notify = (text: string, tone?: "ok" | "error") => void;

const PLATFORMS: SiteLinkRow["platform"][] = [
  "web",
  "android",
  "ios",
  "github",
  "ide",
];

const PLATFORM_LABEL: Record<SiteLinkRow["platform"], string> = {
  web: "Web",
  android: "Android",
  ios: "iOS",
  github: "GitHub",
  ide: "IDE",
};

export function LinksPanel({ notify }: { notify: Notify }) {
  const [links, setLinks] = useState<SiteLinkRow[] | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  async function load() {
    setError("");
    try {
      setLinks(await legacy<SiteLinkRow[]>("links"));
    } catch (cause) {
      setError(message(cause));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  return (
    <Card>
      <PanelTitle
        title={
          <Space>
            <LinkOutlined />
            Liên kết trang giới thiệu
          </Space>
        }
        hint="Năm liên kết công khai trên trang chủ. Để trống URL để ẩn nút."
        extra={<Button onClick={reload}>Làm mới</Button>}
      />
      {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
      {!links && !error ? <LoadingBlock /> : null}
      {links ? (
        <Row gutter={[16, 16]}>
          {PLATFORMS.map((platform) => {
            const link = links.find((entry) => entry.platform === platform);
            return (
              <Col key={platform} xs={24} xl={12}>
                <LinkEditor
                  platform={platform}
                  initial={
                    link ?? {
                      platform,
                      label: PLATFORM_LABEL[platform],
                      url: "",
                      note: "",
                      enabled: false,
                    }
                  }
                  notify={notify}
                  onSaved={reload}
                />
              </Col>
            );
          })}
        </Row>
      ) : null}
    </Card>
  );
}

function LinkEditor({
  platform,
  initial,
  notify,
  onSaved,
}: {
  platform: SiteLinkRow["platform"];
  initial: SiteLinkRow;
  notify: Notify;
  onSaved: () => void;
}) {
  const [form] = Form.useForm<Omit<SiteLinkRow, "platform">>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    form.setFieldsValue({
      label: initial.label,
      url: initial.url,
      note: initial.note,
      enabled: initial.enabled,
    });
  }, [form, initial.label, initial.url, initial.note, initial.enabled]);

  async function submit(values: Omit<SiteLinkRow, "platform">) {
    setBusy(true);
    try {
      await legacy(`links/${platform}`, {
        method: "PATCH",
        body: JSON.stringify(values),
      });
      notify(`Đã lưu liên kết ${PLATFORM_LABEL[platform]}.`);
      onSaved();
    } catch (cause) {
      notify(message(cause), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      size="small"
      title={
        <Space>
          {PLATFORM_LABEL[platform]}
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {platform}
          </Typography.Text>
        </Space>
      }
      extra={
        <Form.Item
          noStyle
          shouldUpdate={(previous, next) => previous.enabled !== next.enabled}
        >
          {({ getFieldValue }) =>
            getFieldValue("enabled") ? (
              <Tag color="green">Hiện</Tag>
            ) : (
              <Tag>Ẩn</Tag>
            )
          }
        </Form.Item>
      }
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => void submit(values)}
      >
        <Form.Item
          name="label"
          label="Nhãn"
          rules={[{ required: true, whitespace: true, max: 40 }]}
        >
          <Input maxLength={40} />
        </Form.Item>
        <Form.Item
          name="url"
          label="URL"
          rules={[
            {
              validator: async (_, value: string | undefined) => {
                const text = value?.trim() ?? "";
                if (text !== "" && !/^(https?:\/\/\S+|\/\S*)$/i.test(text))
                  throw new Error("URL phải bắt đầu bằng http(s):// hoặc /.");
              },
            },
          ]}
        >
          <Input allowClear placeholder="https://… hoặc /duong-dan" />
        </Form.Item>
        <Form.Item name="note" label="Ghi chú" rules={[{ max: 300 }]}>
          <Input.TextArea rows={2} maxLength={300} showCount />
        </Form.Item>
        <Space style={{ justifyContent: "space-between", width: "100%" }}>
          <Form.Item
            name="enabled"
            label="Hiển thị"
            valuePropName="checked"
            style={{ marginBottom: 0 }}
          >
            <Switch />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            icon={<SaveOutlined />}
            loading={busy}
          >
            Lưu
          </Button>
        </Space>
      </Form>
    </Card>
  );
}

export function DevicesPanel({ notify }: { notify: Notify }) {
  const [data, setData] = useState<DeviceList | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [sending, setSending] = useState<string | null>(null);

  async function load() {
    setError("");
    try {
      setData(await legacy<DeviceList>("devices"));
    } catch (cause) {
      setError(message(cause));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  async function test(row: DeviceRow) {
    setSending(row.id);
    try {
      await legacy(`devices/${row.id}/test`, { method: "POST" });
      notify("Đã gửi thông báo thử.");
    } catch (cause) {
      notify(message(cause), "error");
    } finally {
      setSending(null);
    }
  }

  const columns: ColumnsType<DeviceRow> = [
    {
      title: "Người dùng",
      key: "user",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{row.user.nickname}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.user.qchatId} · {row.user.email}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Nền tảng",
      dataIndex: "platform",
      width: 120,
      render: (value: string) => (
        <Tag color={value === "ios" ? "geekblue" : "green"}>{value}</Tag>
      ),
    },
    {
      title: "Token",
      dataIndex: "token",
      render: (value: string) => (
        <Typography.Text
          copyable={{ text: value }}
          style={{ fontSize: 12, fontFamily: "monospace" }}
        >
          {value.length > 36 ? `${value.slice(0, 36)}…` : value}
        </Typography.Text>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 140,
      render: (_, row) => (
        <Button
          size="small"
          icon={<SendOutlined />}
          loading={sending === row.id}
          disabled={!data?.configured}
          onClick={() => void test(row)}
        >
          Gửi thử
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <PanelTitle
          title={
            <Space>
              <MobileOutlined />
              Thiết bị nhận thông báo
            </Space>
          }
          hint="Tối đa 200 thiết bị mới nhất. Gửi thử chỉ hoạt động khi đã cấu hình nhà cung cấp push."
          extra={<Button onClick={reload}>Làm mới</Button>}
        />
        {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
        {!data && !error ? <LoadingBlock /> : null}
        {data ? (
          <>
            {!data.configured ? (
              <Alert
                type="warning"
                showIcon
                icon={<NotificationOutlined />}
                message="Chưa cấu hình push"
                description="Máy chủ chưa có thông tin nhà cung cấp push, nên nút gửi thử bị tắt."
                style={{ marginBottom: 16 }}
              />
            ) : null}
            <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
              <Col xs={12} md={6}>
                <Statistic title="Tổng thiết bị" value={data.total} />
              </Col>
              <Col xs={12} md={6}>
                <Statistic title="Android" value={data.android} />
              </Col>
              <Col xs={12} md={6}>
                <Statistic title="iOS" value={data.ios} />
              </Col>
              <Col xs={12} md={6}>
                <Statistic
                  title="Push"
                  value={data.configured ? "Sẵn sàng" : "Tắt"}
                />
              </Col>
            </Row>
            <Table<DeviceRow>
              rowKey="id"
              size="middle"
              scroll={{ x: "max-content" }}
              columns={columns}
              dataSource={data.items}
              locale={{ emptyText: <EmptyBlock text="Chưa có thiết bị nào." /> }}
              pagination={{ pageSize: 20, showSizeChanger: false }}
            />
          </>
        ) : null}
      </Card>
    </Space>
  );
}
