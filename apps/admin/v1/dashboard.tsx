"use client";

/**
 * Operator dashboard: the seven numbers that say whether the service is
 * healthy, plus the two queues that need a human (reports and feedback).
 */

import {
  CommentOutlined,
  DatabaseOutlined,
  MessageOutlined,
  TeamOutlined,
  UserOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Col,
  Progress,
  Row,
  Space,
  Statistic,
  Typography,
} from "antd";

import {
  formatBytes,
  formatDate,
  legacy,
  useLoad,
  type SectionId,
  type Stats,
} from "./api";
import { ErrorAlert, LoadingBlock, PanelTitle } from "./ui";

export function DashboardPanel({
  onNavigate,
}: {
  onNavigate: (section: SectionId) => void;
}) {
  const stats = useLoad(() => legacy<Stats>("stats"), []);

  if (stats.loading && !stats.data) return <LoadingBlock />;
  if (stats.error)
    return <ErrorAlert error={stats.error} onRetry={stats.reload} />;
  if (!stats.data) return null;
  const data = stats.data;
  const maximum = Math.max(1, ...data.activity.map((row) => row.messages));

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <PanelTitle
          title="Tổng quan"
          hint="Số liệu trực tiếp từ cơ sở dữ liệu, không qua bộ nhớ đệm."
          extra={
            <Button onClick={stats.reload}>Làm mới</Button>
          }
        />
        <Row gutter={[16, 16]}>
          <Col xs={12} md={8} xl={6}>
            <Card size="small" variant="borderless">
              <Statistic
                title="Người dùng"
                value={data.users}
                prefix={<TeamOutlined />}
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {data.usersToday} tài khoản mới hôm nay
              </Typography.Text>
            </Card>
          </Col>
          <Col xs={12} md={8} xl={6}>
            <Card size="small" variant="borderless">
              <Statistic
                title="Tin nhắn"
                value={data.messages}
                prefix={<MessageOutlined />}
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {data.conversations} hội thoại
              </Typography.Text>
            </Card>
          </Col>
          <Col xs={12} md={8} xl={6}>
            <Card size="small" variant="borderless">
              <Statistic
                title="Phiên đang hoạt động"
                value={data.activeSessions}
                prefix={<UserOutlined />}
              />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {data.disabledUsers} tài khoản bị vô hiệu hoá
              </Typography.Text>
            </Card>
          </Col>
          <Col xs={12} md={8} xl={6}>
            <Card size="small" variant="borderless">
              <Statistic
                title="Dung lượng media"
                value={formatBytes(data.storage)}
                prefix={<DatabaseOutlined />}
              />
            </Card>
          </Col>
        </Row>
      </Card>

      {(data.pendingReports > 0 || data.pendingFeedback > 0) && (
        <Alert
          type="warning"
          showIcon
          message="Có mục đang chờ xử lý"
          description={`${data.pendingReports} báo cáo và ${data.pendingFeedback} phản hồi chưa được xử lý.`}
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card>
            <PanelTitle
              title="Tin nhắn 7 ngày"
              hint="Số tin nhắn tạo mỗi ngày (giờ UTC)."
            />
            <Space direction="vertical" size={8} style={{ width: "100%" }}>
              {data.activity.map((row) => (
                <div
                  key={row.date}
                  style={{ display: "flex", alignItems: "center", gap: 12 }}
                >
                  <Typography.Text
                    type="secondary"
                    style={{ width: 88, fontSize: 12 }}
                  >
                    {new Date(row.date).toLocaleDateString("vi-VN")}
                  </Typography.Text>
                  <Progress
                    percent={Math.round((row.messages / maximum) * 100)}
                    showInfo={false}
                    style={{ flex: 1, margin: 0 }}
                  />
                  <Typography.Text style={{ width: 64, textAlign: "right" }}>
                    {row.messages.toLocaleString("vi-VN")}
                  </Typography.Text>
                </div>
              ))}
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card>
            <PanelTitle
              title="Hàng đợi cần xử lý"
              hint="Mở đúng màn hình để xem chi tiết."
            />
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <Space>
                  <WarningOutlined style={{ color: "#fa8c16" }} />
                  <Typography.Text>Báo cáo chờ xử lý</Typography.Text>
                </Space>
                <Space>
                  <Typography.Text strong>
                    {data.pendingReports}
                  </Typography.Text>
                  <Button
                    size="small"
                    onClick={() => onNavigate("reports")}
                  >
                    Mở
                  </Button>
                </Space>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <Space>
                  <CommentOutlined style={{ color: "#1677ff" }} />
                  <Typography.Text>Phản hồi chờ xử lý</Typography.Text>
                </Space>
                <Space>
                  <Typography.Text strong>
                    {data.pendingFeedback}
                  </Typography.Text>
                  <Button
                    size="small"
                    onClick={() => onNavigate("feedback")}
                  >
                    Mở
                  </Button>
                </Space>
              </div>
            </Space>
          </Card>
        </Col>
      </Row>

      <Card>
        <PanelTitle title="Phiên hiện tại" />
        <Space size={24} wrap>
          <div>
            <Typography.Text type="secondary">Vai trò</Typography.Text>
            <div>{data.me.role}</div>
          </div>
          <div>
            <Typography.Text type="secondary">Quyền quản trị</Typography.Text>
            <div>{data.me.permissions.join(", ") || "—"}</div>
          </div>
          <div>
            <Typography.Text type="secondary">Cập nhật</Typography.Text>
            <div>{formatDate(new Date().toISOString())}</div>
          </div>
        </Space>
      </Card>
    </Space>
  );
}
