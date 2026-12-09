"use client";

/**
 * Two audit histories, because the service has two:
 *
 * - `/api/v1` writes `MiniAppAuditEvent`, a hash-chained append-only log. The
 *   chain can be verified on request and exported as CSV; it is the record used
 *   for Mini App operations.
 * - The legacy API still writes `AuditLog` (actor, action, target, time) for
 *   user, payment and moderation actions. It is read-only.
 *
 * Neither table can be edited: PostgreSQL refuses UPDATE/DELETE on the chain,
 * and the UI offers no control on either.
 */

import {
  CheckCircleOutlined,
  DownloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useState } from "react";

import {
  formatDate,
  legacy,
  params,
  short,
  useLoad,
  v1,
  type AuditPage,
  type AuditRecord,
} from "./api";
import {
  EmptyBlock,
  ErrorAlert,
  LoadingBlock,
  PanelTitle,
} from "./ui";

type LegacyAudit = {
  id: string;
  actorId: string;
  action: string;
  targetId: string;
  createdAt: string;
};

export function AuditPanel() {
  return (
    <Card>
      <Tabs
        items={[
          {
            key: "chain",
            label: (
              <Space>
                <SafetyCertificateOutlined />
                Nhật ký v1 (chuỗi băm)
              </Space>
            ),
            children: <ChainAudit />,
          },
          {
            key: "legacy",
            label: "Nhật ký cũ",
            children: <LegacyAudit />,
          },
        ]}
      />
    </Card>
  );
}

function ChainAudit() {
  const [action, setAction] = useState("");
  const [targetId, setTargetId] = useState("");
  const [applied, setApplied] = useState({ action: "", targetId: "" });
  const [verify, setVerify] = useState(false);
  const [after, setAfter] = useState<number | null>(null);
  const [history, setHistory] = useState<(number | null)[]>([]);
  const limit = 50;

  const { data, error, loading, reload } = useLoad<AuditPage>(
    () =>
      v1(
        `audit${params({
          action: applied.action,
          targetId: applied.targetId,
          limit,
          after: after ?? undefined,
          verify: verify ? "1" : "0",
        })}`,
      ),
    [applied.action, applied.targetId, after, verify],
  );

  function apply() {
    setAfter(null);
    setHistory([]);
    setApplied({ action: action.trim(), targetId: targetId.trim() });
  }

  function next() {
    if (!data?.nextCursor) return;
    setHistory((current) => [...current, after]);
    setAfter(Number(data.nextCursor));
  }

  function previous() {
    if (history.length === 0) return;
    setAfter(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  }

  function exportCsv() {
    window.open(
      `/api/admin/v1/audit${params({
        action: applied.action,
        targetId: applied.targetId,
        format: "csv",
      })}`,
      "_blank",
      "noopener",
    );
  }

  const columns: ColumnsType<AuditRecord> = [
    {
      title: "Seq",
      dataIndex: "seq",
      width: 90,
      render: (value: number) => (
        <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
          {value}
        </Typography.Text>
      ),
    },
    {
      title: "Thời gian",
      dataIndex: "createdAt",
      width: 170,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "Người thao tác",
      key: "actor",
      width: 170,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
            {short(row.actorId, 8)}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {row.role || "—"}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Hành động",
      dataIndex: "action",
      render: (value: string) => (
        <Typography.Text strong style={{ fontSize: 12 }}>
          {value}
        </Typography.Text>
      ),
    },
    {
      title: "Đối tượng",
      dataIndex: "targetId",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text
            style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-all" }}
          >
            {row.targetId || "—"}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {row.method} {row.path}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Request",
      dataIndex: "requestId",
      width: 150,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontFamily: "monospace", fontSize: 11 }}>
          {short(value, 10)}
        </Typography.Text>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Space wrap style={{ width: "100%", justifyContent: "space-between" }}>
        <Space wrap>
          <Input
            allowClear
            value={action}
            placeholder="Hành động, ví dụ admin.app.revoke"
            style={{ width: 260 }}
            onChange={(event) => setAction(event.target.value)}
            onPressEnter={apply}
          />
          <Input
            allowClear
            value={targetId}
            placeholder="Đối tượng: appId, key id, phiên bản"
            style={{ width: 260 }}
            onChange={(event) => setTargetId(event.target.value)}
            onPressEnter={apply}
          />
          <Checkbox
            checked={verify}
            onChange={(event) => setVerify(event.target.checked)}
          >
            Kiểm tra chuỗi
          </Checkbox>
          <Button type="primary" onClick={apply}>
            Áp dụng
          </Button>
        </Space>
        <Space>
          <Button icon={<DownloadOutlined />} onClick={exportCsv}>
            CSV
          </Button>
          <Button onClick={reload}>Làm mới</Button>
        </Space>
      </Space>

      {data?.verification ? (
        data.verification.intact ? (
          <Alert
            type="success"
            showIcon
            icon={<CheckCircleOutlined />}
            message={`Chuỗi nguyên vẹn qua ${data.verification.checked} dòng.`}
            description={
              data.verification.headSeq !== null
                ? `Seq đầu chuỗi: ${data.verification.headSeq}.`
                : undefined
            }
          />
        ) : (
          <Alert
            type="error"
            showIcon
            icon={<WarningOutlined />}
            message={`Chuỗi bị đứt tại seq ${data.verification.firstBrokenSeq ?? "?"}.`}
          />
        )
      ) : null}

      {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock /> : null}

      <Table<AuditRecord>
        rowKey="id"
        size="small"
        loading={loading}
        columns={columns}
        dataSource={data?.items ?? []}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <EmptyBlock text="Không có dòng nào khớp." /> }}
        pagination={false}
      />

      <Space style={{ justifyContent: "space-between", width: "100%" }}>
        <Button onClick={previous} disabled={history.length === 0}>
          Trang trước
        </Button>
        <Typography.Text type="secondary">
          Trang {history.length + 1}
        </Typography.Text>
        <Button onClick={next} disabled={!data?.nextCursor}>
          Trang sau
        </Button>
      </Space>
    </Space>
  );
}

function LegacyAudit() {
  const { data, error, loading, reload } = useLoad<LegacyAudit[]>(
    () => legacy<LegacyAudit[]>("audit"),
    [],
  );

  const columns: ColumnsType<LegacyAudit> = [
    {
      title: "Thời gian",
      dataIndex: "createdAt",
      width: 170,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "Người thao tác",
      dataIndex: "actorId",
      width: 220,
      render: (value: string) => (
        <Typography.Text style={{ fontFamily: "monospace", fontSize: 12 }}>
          {value}
        </Typography.Text>
      ),
    },
    {
      title: "Hành động",
      dataIndex: "action",
      render: (value: string) => <Tag color="blue">{value}</Tag>,
    },
    {
      title: "Đối tượng",
      dataIndex: "targetId",
      render: (value: string) => (
        <Typography.Text style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-all" }}>
          {value || "—"}
        </Typography.Text>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <Space style={{ width: "100%", justifyContent: "space-between" }}>
        <Typography.Text type="secondary">
          100 dòng mới nhất. Bảng chỉ đọc.
        </Typography.Text>
        <Button onClick={reload}>Làm mới</Button>
      </Space>
      {error ? <ErrorAlert error={error} onRetry={reload} /> : null}
      <Table<LegacyAudit>
        rowKey="id"
        size="small"
        loading={loading && !data}
        columns={columns}
        dataSource={data ?? []}
        scroll={{ x: "max-content" }}
        locale={{ emptyText: <EmptyBlock text="Chưa có bản ghi nào." /> }}
        pagination={{ pageSize: 20, showSizeChanger: false }}
      />
    </Space>
  );
}
