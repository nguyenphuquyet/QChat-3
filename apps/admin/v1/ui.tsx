"use client";

/**
 * Small presentational pieces shared by the admin panels. They are wrappers
 * around antd so the console keeps one status vocabulary: a `PUBLISHED` app is
 * green everywhere, an `OPEN` report is orange everywhere.
 */

import {
  Alert,
  Button,
  Empty,
  Form,
  Input,
  Modal,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import { useState, type ReactNode } from "react";

export function StatusTag({ status }: { status: string }) {
  const color =
    status === "PUBLISHED" || status === "SUCCEEDED" || status === "RESOLVED"
      ? "green"
      : status === "REVOKED" ||
          status === "FAILED" ||
          status === "CANCELLED"
        ? "red"
        : status === "SUSPENDED" ||
            status === "QUEUED" ||
            status === "OPEN" ||
            status === "PENDING"
          ? "orange"
          : status === "RUNNING"
            ? "blue"
            : status === "ADMIN"
              ? "geekblue"
              : "default";
  return <Tag color={color}>{status}</Tag>;
}

export function SectionTag({ section }: { section: string }) {
  const color =
    section === "system"
      ? "default"
      : section === "users"
        ? "blue"
        : section === "payments"
          ? "gold"
          : section === "miniapps"
            ? "purple"
            : section === "audit"
              ? "red"
              : "cyan";
  return <Tag color={color}>{section}</Tag>;
}

export function ErrorAlert({
  error,
  onRetry,
}: {
  error: string;
  onRetry?: () => void;
}) {
  return (
    <Alert
      type="error"
      showIcon
      message={error}
      action={
        onRetry ? (
          <Button size="small" onClick={onRetry}>
            Thử lại
          </Button>
        ) : undefined
      }
      style={{ marginBottom: 16 }}
    />
  );
}

export function LoadingBlock({ label = "Đang tải…" }: { label?: string }) {
  return (
    <div style={{ padding: "32px 0", textAlign: "center" }}>
      <Spin />
      <Typography.Text type="secondary" style={{ marginLeft: 12 }}>
        {label}
      </Typography.Text>
    </div>
  );
}

export function EmptyBlock({ text }: { text: string }) {
  return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text} />;
}

export function KeyValue({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div style={{ minWidth: 0 }}>
      <Typography.Text
        type="secondary"
        style={{
          display: "block",
          fontSize: 11,
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: 0.4,
        }}
      >
        {label}
      </Typography.Text>
      <div style={{ marginTop: 2, wordBreak: "break-word" }}>{children}</div>
    </div>
  );
}

export function PreBlock({ children }: { children: ReactNode }) {
  return (
    <pre
      style={{
        maxHeight: 380,
        overflow: "auto",
        margin: 0,
        padding: 12,
        borderRadius: 8,
        background: "#141414",
        color: "#f0f0f0",
        fontSize: 12,
        lineHeight: 1.6,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      }}
    >
      {children}
    </pre>
  );
}

export function PanelTitle({
  title,
  hint,
  extra,
}: {
  title: ReactNode;
  hint?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 16,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <Typography.Title level={5} style={{ margin: 0 }}>
          {title}
        </Typography.Title>
        {hint ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {hint}
          </Typography.Text>
        ) : null}
      </div>
      {extra ? <Space wrap>{extra}</Space> : null}
    </div>
  );
}

export function plain(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value === "" ? "—" : value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value))
    return value.length === 0 ? "—" : value.map((entry) => plain(entry)).join(", ");
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/**
 * A destructive action that requires a written reason. The reason is stored on
 * the record and shown to the developer, so it is never allowed to be blank.
 */
export function ReasonModal({
  open,
  title,
  hint,
  confirmLabel,
  danger = true,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  hint: string;
  confirmLabel: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const [busy, setBusy] = useState(false);

  async function submit() {
    const values = await form.validateFields();
    setBusy(true);
    try {
      await onConfirm(values.reason.trim());
      form.resetFields();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={title}
      okText={confirmLabel}
      cancelText="Huỷ"
      okButtonProps={{ danger, loading: busy }}
      onOk={() => void submit()}
      onCancel={() => {
        form.resetFields();
        onCancel();
      }}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
        {hint}
      </Typography.Paragraph>
      <Form form={form} layout="vertical">
        <Form.Item
          name="reason"
          label="Lý do"
          rules={[
            { required: true, whitespace: true, message: "Nhập lý do." },
            { min: 3, max: 500, message: "Lý do từ 3 đến 500 ký tự." },
          ]}
        >
          <Input.TextArea
            rows={4}
            maxLength={500}
            showCount
            placeholder="Lý do được lưu lại và hiển thị cho nhà phát triển."
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
