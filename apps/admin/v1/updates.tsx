"use client";

/**
 * App releases: the rows the mobile update dialog reads on launch.
 *
 * The newest enabled row for a platform is the one the app compares itself
 * against. "Bắt buộc cập nhật" makes the dialog non-dismissible; the link in
 * that row is what "Cập nhật ngay" opens.
 */

import {
  CloudDownloadOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useState } from "react";

import { formatDate, legacy, message, type AppReleaseRow } from "./api";
import { EmptyBlock, ErrorAlert, LoadingBlock, PanelTitle } from "./ui";

type Notify = (text: string, tone?: "ok" | "error") => void;

type ReleaseForm = {
  platform: "android" | "ios";
  version: string;
  build: number;
  url: string;
  notes: string;
  force: boolean;
  enabled: boolean;
};

const PLATFORM_LABEL: Record<ReleaseForm["platform"], string> = {
  android: "Android",
  ios: "iOS",
};

const VERSION_PATTERN = /^v?\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]+)?$/;

export function UpdatesPanel({ notify }: { notify: Notify }) {
  const [items, setItems] = useState<AppReleaseRow[] | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState<AppReleaseRow | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm<ReleaseForm>();

  async function load() {
    setError("");
    try {
      const result = await legacy<{ items: AppReleaseRow[] }>("updates");
      setItems(result.items);
    } catch (cause) {
      setError(message(cause));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  function openCreate() {
    setEditing(null);
    form.setFieldsValue({
      platform: "android",
      version: "",
      build: 0,
      url: "",
      notes: "",
      force: false,
      enabled: true,
    });
    setOpen(true);
  }

  function openEdit(row: AppReleaseRow) {
    setEditing(row);
    form.setFieldsValue({
      platform: row.platform,
      version: row.version,
      build: row.build,
      url: row.url,
      notes: row.notes,
      force: row.force,
      enabled: row.enabled,
    });
    setOpen(true);
  }

  async function submit() {
    const values = await form.validateFields();
    setBusy(true);
    try {
      if (editing) {
        await legacy(`updates/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(values),
        });
        notify("Đã cập nhật phiên bản.");
      } else {
        await legacy("updates", {
          method: "POST",
          body: JSON.stringify(values),
        });
        notify("Đã thêm phiên bản.");
      }
      setOpen(false);
      reload();
    } catch (cause) {
      notify(message(cause), "error");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(row: AppReleaseRow, patch: Partial<ReleaseForm>) {
    try {
      await legacy(`updates/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  async function remove(row: AppReleaseRow) {
    try {
      await legacy(`updates/${row.id}`, { method: "DELETE" });
      notify("Đã xoá phiên bản.");
      reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const columns: ColumnsType<AppReleaseRow> = [
    {
      title: "Nền tảng",
      dataIndex: "platform",
      width: 120,
      render: (value: AppReleaseRow["platform"]) => (
        <Tag color={value === "ios" ? "geekblue" : "green"}>
          {PLATFORM_LABEL[value]}
        </Tag>
      ),
    },
    {
      title: "Phiên bản",
      key: "version",
      width: 160,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>{row.version}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            build {row.build}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Bắt buộc",
      dataIndex: "force",
      width: 110,
      render: (_, row) => (
        <Switch
          size="small"
          checked={row.force}
          onChange={(checked) => void toggle(row, { force: checked })}
        />
      ),
    },
    {
      title: "Hiển thị",
      dataIndex: "enabled",
      width: 110,
      render: (_, row) => (
        <Switch
          size="small"
          checked={row.enabled}
          onChange={(checked) => void toggle(row, { enabled: checked })}
        />
      ),
    },
    {
      title: "Liên kết cập nhật",
      dataIndex: "url",
      render: (value: string) =>
        value ? (
          <Typography.Link
            href={value}
            target="_blank"
            rel="noreferrer"
            ellipsis
            style={{ maxWidth: 280 }}
          >
            {value}
          </Typography.Link>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: "Ghi chú",
      dataIndex: "notes",
      ellipsis: true,
      render: (value: string) =>
        value || <Typography.Text type="secondary">—</Typography.Text>,
    },
    {
      title: "Cập nhật",
      dataIndex: "updatedAt",
      width: 160,
      render: (value: string) => formatDate(value),
    },
    {
      title: "",
      key: "actions",
      width: 110,
      render: (_, row) => (
        <Space size={4}>
          <Button
            size="small"
            icon={<EditOutlined />}
            aria-label="Sửa"
            onClick={() => openEdit(row)}
          />
          <Popconfirm
            title="Xoá phiên bản này?"
            description="App sẽ không còn thấy bản này trong thông báo cập nhật."
            okText="Xoá"
            cancelText="Huỷ"
            okButtonProps={{ danger: true }}
            onConfirm={() => void remove(row)}
          >
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              aria-label="Xoá"
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card>
      <PanelTitle
        title={
          <Space>
            <CloudDownloadOutlined />
            Cập nhật ứng dụng
          </Space>
        }
        hint="Bản mới nhất đang bật cho mỗi nền tảng sẽ hiện thông báo trong app. Bật “Bắt buộc cập nhật” để người dùng không thể bỏ qua."
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={reload}>
              Làm mới
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              Thêm phiên bản
            </Button>
          </Space>
        }
      />
      {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
      {!items && !error ? <LoadingBlock /> : null}
      {items ? (
        <Table<AppReleaseRow>
          rowKey="id"
          size="middle"
          scroll={{ x: "max-content" }}
          columns={columns}
          dataSource={items}
          locale={{
            emptyText: <EmptyBlock text="Chưa có phiên bản nào." />,
          }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
        />
      ) : null}

      <Modal
        open={open}
        title={editing ? "Sửa phiên bản" : "Thêm phiên bản"}
        okText={editing ? "Lưu" : "Thêm"}
        cancelText="Huỷ"
        confirmLoading={busy}
        onOk={() => void submit()}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item
            name="platform"
            label="Nền tảng"
            rules={[{ required: true, message: "Chọn nền tảng." }]}
          >
            <Select
              options={[
                { value: "android", label: "Android" },
                { value: "ios", label: "iOS" },
              ]}
            />
          </Form.Item>
          <Space size={12} style={{ display: "flex" }}>
            <Form.Item
              name="version"
              label="Phiên bản"
              style={{ flex: 1 }}
              rules={[
                { required: true, message: "Nhập phiên bản." },
                {
                  pattern: VERSION_PATTERN,
                  message: "Ví dụ 1.1.1 hoặc 1.2.0+7.",
                },
              ]}
            >
              <Input placeholder="1.1.1" maxLength={40} />
            </Form.Item>
            <Form.Item
              name="build"
              label="Build"
              style={{ width: 140 }}
              rules={[{ required: true, message: "Nhập build." }]}
            >
              <InputNumber
                min={0}
                max={2_000_000_000}
                style={{ width: "100%" }}
              />
            </Form.Item>
          </Space>
          <Form.Item
            name="url"
            label="Liên kết cập nhật"
            rules={[
              {
                validator: async (_, value: string | undefined) => {
                  const text = value?.trim() ?? "";
                  if (text !== "" && !/^https?:\/\/\S+$/i.test(text))
                    throw new Error("URL phải bắt đầu bằng http(s)://.");
                  if (text === "" && form.getFieldValue("force"))
                    throw new Error("Bắt buộc cập nhật cần có liên kết.");
                },
              },
            ]}
          >
            <Input allowClear placeholder="https://…" maxLength={500} />
          </Form.Item>
          <Form.Item name="notes" label="Ghi chú" rules={[{ max: 2000 }]}>
            <Input.TextArea rows={3} maxLength={2000} showCount />
          </Form.Item>
          <Space size={24}>
            <Form.Item
              name="force"
              label="Bắt buộc cập nhật"
              valuePropName="checked"
              style={{ marginBottom: 0 }}
            >
              <Switch />
            </Form.Item>
            <Form.Item
              name="enabled"
              label="Hiển thị"
              valuePropName="checked"
              style={{ marginBottom: 0 }}
            >
              <Switch />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
    </Card>
  );
}
