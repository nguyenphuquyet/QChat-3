"use client";

/**
 * Moderation queues: user reports and product feedback.
 *
 * Both legacy reads return the newest 100 rows; both mutations are one
 * `PATCH` that moves the row to RESOLVED or DISMISSED and writes an audit row.
 * A report targets a conversation, and the API resolves the chat and its
 * members so a moderator can identify it without reading message bodies.
 */

import {
  CheckOutlined,
  CloseOutlined,
  CommentOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  Button,
  Card,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";

import {
  formatDate,
  legacy,
  message,
  useLoad,
  type LegacyFeedback,
  type LegacyReport,
} from "./api";
import {
  EmptyBlock,
  ErrorAlert,
  LoadingBlock,
  PanelTitle,
  StatusTag,
} from "./ui";

type Notify = (text: string, tone?: "ok" | "error") => void;

export function ReportsPanel({ notify }: { notify: Notify }) {
  const reports = useLoad(() => legacy<LegacyReport[]>("reports"), []);

  async function decide(row: LegacyReport, status: "RESOLVED" | "DISMISSED") {
    try {
      await legacy(`reports/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      notify(status === "RESOLVED" ? "Đã xử lý báo cáo." : "Đã bỏ qua báo cáo.");
      reports.reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const columns: ColumnsType<LegacyReport> = [
    {
      title: "Đối tượng",
      key: "target",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>
            {row.conversation
              ? row.conversation.title ||
                (row.conversation.kind === "DIRECT"
                  ? "Hội thoại riêng"
                  : row.conversation.kind)
              : row.targetUser
                ? `${row.targetUser.nickname} (${row.targetUser.qchatId})`
                : row.targetId}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.conversation
              ? `${row.conversation._count.members} thành viên · tạo ${formatDate(
                  row.conversation.createdAt,
                )}`
              : row.targetUser?.email || "—"}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Người báo cáo",
      key: "reporter",
      width: 200,
      render: (_, row) =>
        row.reporter ? (
          <Space direction="vertical" size={0}>
            <span>{row.reporter.nickname}</span>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {row.reporter.qchatId}
            </Typography.Text>
          </Space>
        ) : (
          <Typography.Text type="secondary">{row.reporterId}</Typography.Text>
        ),
    },
    {
      title: "Lý do",
      dataIndex: "reason",
      render: (reason: string) => (
        <Typography.Paragraph
          style={{ margin: 0, maxWidth: 360 }}
          ellipsis={{ rows: 3, expandable: true, symbol: "mở" }}
        >
          {reason}
        </Typography.Paragraph>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      width: 120,
      render: (status: string) => <StatusTag status={status} />,
    },
    {
      title: "Tạo lúc",
      dataIndex: "createdAt",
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
      width: 190,
      render: (_, row) =>
        row.status === "OPEN" ? (
          <Space size={4}>
            <Button
              size="small"
              type="primary"
              icon={<CheckOutlined />}
              onClick={() => void decide(row, "RESOLVED")}
            >
              Xử lý
            </Button>
            <Button
              size="small"
              icon={<CloseOutlined />}
              onClick={() => void decide(row, "DISMISSED")}
            >
              Bỏ qua
            </Button>
          </Space>
        ) : null,
    },
  ];

  return (
    <Card>
      <PanelTitle
        title={
          <Space>
            <WarningOutlined />
            Báo cáo
          </Space>
        }
        hint="Báo cáo nhắm vào một hội thoại; nội dung tin nhắn không được trả về."
        extra={<Button onClick={reports.reload}>Làm mới</Button>}
      />
      {reports.error ? (
        <ErrorAlert error={reports.error} onRetry={reports.reload} />
      ) : null}
      {reports.loading && !reports.data ? <LoadingBlock /> : null}
      {reports.data ? (
        <Table<LegacyReport>
          rowKey="id"
          size="middle"
          scroll={{ x: "max-content" }}
          columns={columns}
          dataSource={reports.data}
          locale={{
            emptyText: <EmptyBlock text="Không có báo cáo nào." />,
          }}
          expandable={{
            rowExpandable: (row) =>
              (row.conversation?.members.length ?? 0) > 0,
            expandedRowRender: (row) => (
              <Space wrap size={[4, 4]}>
                {(row.conversation?.members ?? []).map((member) => (
                  <Tag key={member.user.id}>
                    {member.user.nickname} ({member.user.qchatId}) · {member.role}
                  </Tag>
                ))}
              </Space>
            ),
          }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
        />
      ) : null}
    </Card>
  );
}

export function FeedbackPanel({ notify }: { notify: Notify }) {
  const feedback = useLoad(() => legacy<LegacyFeedback[]>("feedback"), []);

  async function decide(
    row: LegacyFeedback,
    status: "RESOLVED" | "DISMISSED",
  ) {
    try {
      await legacy(`feedback/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      notify(
        status === "RESOLVED"
          ? "Đã đánh dấu phản hồi đã xử lý."
          : "Đã bỏ qua phản hồi.",
      );
      feedback.reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const columns: ColumnsType<LegacyFeedback> = [
    {
      title: "Nội dung",
      dataIndex: "content",
      render: (content: string) => (
        <Typography.Paragraph
          style={{ margin: 0, maxWidth: 520 }}
          ellipsis={{ rows: 4, expandable: true, symbol: "mở" }}
        >
          {content}
        </Typography.Paragraph>
      ),
    },
    {
      title: "Người gửi",
      key: "user",
      width: 200,
      render: (_, row) =>
        row.user ? (
          <Space direction="vertical" size={0}>
            <span>{row.user.nickname}</span>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {row.user.qchatId} · {row.user.email}
            </Typography.Text>
          </Space>
        ) : (
          row.userId
        ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      width: 120,
      render: (status: string) => <StatusTag status={status} />,
    },
    {
      title: "Gửi lúc",
      dataIndex: "createdAt",
      width: 170,
      render: (value: string) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "Xử lý lúc",
      dataIndex: "handledAt",
      width: 170,
      render: (value: string | null) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatDate(value)}
        </Typography.Text>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 190,
      render: (_, row) =>
        row.status === "OPEN" ? (
          <Space size={4}>
            <Button
              size="small"
              type="primary"
              icon={<CheckOutlined />}
              onClick={() => void decide(row, "RESOLVED")}
            >
              Xử lý
            </Button>
            <Button
              size="small"
              icon={<CloseOutlined />}
              onClick={() => void decide(row, "DISMISSED")}
            >
              Bỏ qua
            </Button>
          </Space>
        ) : null,
    },
  ];

  return (
    <Card>
      <PanelTitle
        title={
          <Space>
            <CommentOutlined />
            Phản hồi
          </Space>
        }
        hint="Phản hồi do người dùng gửi từ ứng dụng."
        extra={<Button onClick={feedback.reload}>Làm mới</Button>}
      />
      {feedback.error ? (
        <ErrorAlert error={feedback.error} onRetry={feedback.reload} />
      ) : null}
      {feedback.loading && !feedback.data ? <LoadingBlock /> : null}
      {feedback.data ? (
        <Table<LegacyFeedback>
          rowKey="id"
          size="middle"
          scroll={{ x: "max-content" }}
          columns={columns}
          dataSource={feedback.data}
          locale={{
            emptyText: <EmptyBlock text="Không có phản hồi nào." />,
          }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
        />
      ) : null}
    </Card>
  );
}
