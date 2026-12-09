"use client";

/**
 * QChat Admin Console shell.
 *
 * One Ant Design surface for every management area. The menu is permission
 * gated: a manager only sees the sections they hold, and `fullAdmin` sees all.
 * The API enforces the same rule again, so hiding an item is convenience, not
 * security.
 *
 * The console never holds an access token. `/api/admin/session` keeps the
 * httpOnly refresh cookie; `/api/admin/v1/*` and `/api/admin/legacy/*` exchange
 * it server-side on each request.
 */

import {
  AuditOutlined,
  BugOutlined,
  CloseOutlined,
  CloudDownloadOutlined,
  CloudServerOutlined,
  CommentOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  KeyOutlined,
  LinkOutlined,
  LogoutOutlined,
  MenuOutlined,
  MobileOutlined,
  MoneyCollectOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import {
  App as AntApp,
  Avatar,
  Button,
  Card,
  ConfigProvider,
  Drawer,
  Form,
  Input,
  Layout,
  Menu,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import viVN from "antd/locale/vi_VN";
import type { MenuProps } from "antd";
import { useEffect, useMemo, useState } from "react";

import {
  ApiError,
  message,
  SECTION_LABEL,
  type SectionId,
  type Session,
} from "./api";
import { AuditPanel } from "./audit";
import { DashboardPanel } from "./dashboard";
import { DataPanel } from "./data";
import { AppsPanel, CrashesPanel, KeysPanel } from "./miniapps";
import { FeedbackPanel, ReportsPanel } from "./moderation";
import { PaymentsPanel } from "./payments";
import { DevicesPanel, LinksPanel } from "./platform";
import { UpdatesPanel } from "./updates";
import { UsersPanel } from "./users";

type Section =
  | "dashboard"
  | "users"
  | "apps"
  | "keys"
  | "crashes"
  | "reports"
  | "feedback"
  | "payments"
  | "landing"
  | "devices"
  | "updates"
  | "data"
  | "audit";

const SECTION_PERMISSION: Partial<Record<Section, SectionId>> = {
  users: "users",
  apps: "miniapps",
  keys: "miniapps",
  crashes: "miniapps",
  reports: "reports",
  feedback: "feedback",
  payments: "payments",
  landing: "landing",
  devices: "devices",
  updates: "updates",
  audit: "audit",
};

const SECTION_TITLE: Record<Section, string> = {
  dashboard: "Tổng quan",
  users: "Người dùng",
  apps: "Ứng dụng Mini App",
  keys: "Khoá API",
  crashes: "Báo cáo lỗi",
  reports: "Báo cáo vi phạm",
  feedback: "Phản hồi",
  payments: "Thanh toán",
  landing: "Trang giới thiệu",
  devices: "Thiết bị",
  updates: "Cập nhật ứng dụng",
  data: "Dữ liệu",
  audit: "Nhật ký",
};

function allowed(session: Session, section: Section) {
  if (section === "dashboard" || section === "data") return true;
  const permission = SECTION_PERMISSION[section];
  return Boolean(
    permission &&
    (session.fullAdmin || session.permissions.includes(permission)),
  );
}

export default function AdminConsole() {
  return (
    <ConfigProvider locale={viVN}>
      <AntApp>
        <Console />
      </AntApp>
    </ConfigProvider>
  );
}

function Console() {
  const { message: toast } = AntApp.useApp();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [section, setSection] = useState<Section>("dashboard");
  const [mobileNav, setMobileNav] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 991.98px)");
    const update = () => {
      setIsMobile(query.matches);
      if (!query.matches) setMobileNav(false);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const notify = useMemo(
    () =>
      (text: string, tone: "ok" | "error" = "ok") => {
        if (tone === "error") void toast.error(text);
        else void toast.success(text);
      },
    [toast],
  );

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch("/api/admin/session", {
          cache: "no-store",
        });
        setSession(response.ok ? ((await response.json()) as Session) : null);
      } catch {
        setSession(null);
      }
    })();
  }, []);

  useEffect(() => {
    const expired = () => setSession(null);
    window.addEventListener("qchat:unauthorized", expired);
    return () => window.removeEventListener("qchat:unauthorized", expired);
  }, []);

  useEffect(() => {
    if (session && !allowed(session, section)) setSection("dashboard");
  }, [session, section]);

  async function signOut() {
    await fetch("/api/admin/session", { method: "DELETE" }).catch(() => {});
    setSession(null);
  }

  if (session === undefined)
    return (
      <div
        style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}
      >
        <Spin size="large" tip="Đang kiểm tra phiên…">
          <div style={{ padding: 48 }} />
        </Spin>
      </div>
    );

  if (session === null) return <SignIn onSignedIn={setSession} />;

  return (
    <Layout style={{ minHeight: "100vh" }}>
      {isMobile ? null : (
        <Layout.Sider
          width={248}
          theme="light"
          trigger={null}
          style={{
            borderRight: "1px solid #f0f0f0",
            height: "100vh",
            position: "sticky",
            top: 0,
            overflow: "hidden",
          }}
        >
          <Brand
            session={session}
            active={section}
            onNavigate={setSection}
            onSignOut={signOut}
          />
        </Layout.Sider>
      )}
      <Layout style={{ minWidth: 0 }}>
        <Layout.Header
          style={{
            position: "sticky",
            top: 0,
            zIndex: 20,
            height: 64,
            lineHeight: "normal",
            background: "#fff",
            borderBottom: "1px solid #f0f0f0",
            padding: isMobile ? "0 12px" : "0 24px",
            display: "flex",
            alignItems: "center",
            gap: isMobile ? 8 : 16,
          }}
        >
          {isMobile ? (
            <Button
              type="text"
              icon={<MenuOutlined />}
              aria-label="Mở menu"
              onClick={() => setMobileNav(true)}
            />
          ) : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <Typography.Text
              strong
              ellipsis
              style={{ display: "block", fontSize: 16, lineHeight: "22px" }}
            >
              {SECTION_TITLE[section]}
            </Typography.Text>
            {isMobile ? null : (
              <Typography.Text
                type="secondary"
                style={{ display: "block", fontSize: 12, lineHeight: "18px" }}
              >
                QChat Admin · dữ liệu trực tiếp
              </Typography.Text>
            )}
          </div>
          <Space size={8}>
            {isMobile ? null : session.fullAdmin ? (
              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                Toàn quyền
              </Tag>
            ) : (
              <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                {session.permissions.length} quyền
              </Tag>
            )}
            <Button
              icon={<LogoutOutlined />}
              onClick={() => void signOut()}
              aria-label="Đăng xuất"
            >
              {isMobile ? null : "Đăng xuất"}
            </Button>
          </Space>
        </Layout.Header>
        <Layout.Content style={{ padding: isMobile ? 12 : 24, minWidth: 0 }}>
          <SectionBody
            section={section}
            session={session}
            notify={notify}
            onNavigate={setSection}
          />
        </Layout.Content>
      </Layout>

      <Drawer
        placement="left"
        width={280}
        open={mobileNav}
        onClose={() => setMobileNav(false)}
        closable={false}
        styles={{ body: { padding: 0 } }}
      >
        <Brand
          session={session}
          active={section}
          onNavigate={(next) => {
            setSection(next);
            setMobileNav(false);
          }}
          onSignOut={() => {
            setMobileNav(false);
            void signOut();
          }}
          onClose={() => setMobileNav(false)}
        />
      </Drawer>
    </Layout>
  );
}

function Brand({
  session,
  active,
  onNavigate,
  onSignOut,
  onClose,
}: {
  session: Session;
  active: Section;
  onNavigate: (section: Section) => void;
  onSignOut: () => void;
  onClose?: () => void;
}) {
  const items = useMemo<MenuProps["items"]>(() => {
    const list: NonNullable<MenuProps["items"]> = [
      { key: "dashboard", icon: <DashboardOutlined />, label: "Tổng quan" },
    ];
    if (allowed(session, "users"))
      list.push({ key: "users", icon: <TeamOutlined />, label: "Người dùng" });
    if (
      allowed(session, "apps") ||
      allowed(session, "keys") ||
      allowed(session, "crashes")
    ) {
      const children: NonNullable<MenuProps["items"]> = [];
      if (allowed(session, "apps"))
        children.push({
          key: "apps",
          icon: <CloudServerOutlined />,
          label: "Ứng dụng",
        });
      if (allowed(session, "keys"))
        children.push({
          key: "keys",
          icon: <KeyOutlined />,
          label: "Khoá API",
        });
      if (allowed(session, "crashes"))
        children.push({
          key: "crashes",
          icon: <BugOutlined />,
          label: "Báo cáo lỗi",
        });
      list.push({
        key: "miniapps",
        icon: <CloudServerOutlined />,
        label: "Mini Apps",
        children,
      });
    }
    if (allowed(session, "reports"))
      list.push({
        key: "reports",
        icon: <WarningOutlined />,
        label: "Báo cáo vi phạm",
      });
    if (allowed(session, "feedback"))
      list.push({
        key: "feedback",
        icon: <CommentOutlined />,
        label: "Phản hồi",
      });
    if (allowed(session, "payments"))
      list.push({
        key: "payments",
        icon: <MoneyCollectOutlined />,
        label: "Thanh toán",
      });
    if (allowed(session, "landing"))
      list.push({
        key: "landing",
        icon: <LinkOutlined />,
        label: "Trang giới thiệu",
      });
    if (allowed(session, "devices"))
      list.push({
        key: "devices",
        icon: <MobileOutlined />,
        label: "Thiết bị",
      });
    if (allowed(session, "updates"))
      list.push({
        key: "updates",
        icon: <CloudDownloadOutlined />,
        label: "Cập nhật ứng dụng",
      });
    list.push({ key: "data", icon: <DatabaseOutlined />, label: "Dữ liệu" });
    if (allowed(session, "audit"))
      list.push({ key: "audit", icon: <AuditOutlined />, label: "Nhật ký" });
    return list;
  }, [session]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "20px 16px 16px 20px",
        }}
      >
        <Avatar
          shape="square"
          size={40}
          style={{ background: "#1677ff", flex: "0 0 auto" }}
          icon={<SafetyCertificateOutlined />}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          <Typography.Text
            strong
            style={{ display: "block", lineHeight: "22px" }}
          >
            QChat Admin
          </Typography.Text>
          <Typography.Text
            type="secondary"
            style={{ display: "block", fontSize: 12, lineHeight: "18px" }}
            ellipsis
          >
            {session.nickname || session.qchatId}
          </Typography.Text>
        </div>
        {onClose ? (
          <Button
            type="text"
            icon={<CloseOutlined />}
            aria-label="Đóng menu"
            onClick={onClose}
          />
        ) : null}
      </div>

      <Menu
        mode="inline"
        selectedKeys={[active]}
        defaultOpenKeys={["miniapps"]}
        items={items}
        onClick={({ key }) => onNavigate(key as Section)}
        style={{ borderInlineEnd: 0, flex: 1, overflow: "auto" }}
      />

      <div
        style={{
          borderTop: "1px solid #f0f0f0",
          padding: 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Typography.Text
          type="secondary"
          style={{ fontSize: 12, minWidth: 0, flex: 1, lineHeight: "18px" }}
          ellipsis
        >
          {session.role === "ADMIN"
            ? "Quản trị viên"
            : session.permissions
                .map((value) => SECTION_LABEL[value as SectionId] ?? value)
                .join(", ")}
        </Typography.Text>
        <Button
          type="text"
          size="small"
          icon={<LogoutOutlined />}
          onClick={onSignOut}
        />
      </div>
    </div>
  );
}

function SectionBody({
  section,
  session,
  notify,
  onNavigate,
}: {
  section: Section;
  session: Session;
  notify: (text: string, tone?: "ok" | "error") => void;
  onNavigate: (section: Section) => void;
}) {
  switch (section) {
    case "dashboard":
      return (
        <DashboardPanel onNavigate={(next) => onNavigate(next as Section)} />
      );
    case "users":
      return <UsersPanel session={session} notify={notify} />;
    case "apps":
      return <AppsPanel notify={notify} />;
    case "keys":
      return <KeysPanel notify={notify} />;
    case "crashes":
      return <CrashesPanel />;
    case "reports":
      return <ReportsPanel notify={notify} />;
    case "feedback":
      return <FeedbackPanel notify={notify} />;
    case "payments":
      return <PaymentsPanel notify={notify} />;
    case "landing":
      return <LinksPanel notify={notify} />;
    case "devices":
      return <DevicesPanel notify={notify} />;
    case "updates":
      return <UpdatesPanel notify={notify} />;
    case "data":
      return <DataPanel notify={notify} />;
    case "audit":
      return <AuditPanel />;
    default:
      return null;
  }
}

function SignIn({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(values: { identifier: string; password: string }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok)
        throw new ApiError(body.error ?? "SERVICE_ERROR", response.status);
      onSignedIn(body as Session);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <Card style={{ width: "100%", maxWidth: 400 }}>
        <Space direction="vertical" size={4} style={{ marginBottom: 24 }}>
          <Avatar
            shape="square"
            size={44}
            style={{ background: "#1677ff" }}
            icon={<SafetyCertificateOutlined />}
          />
          <Typography.Title level={3} style={{ margin: "8px 0 0" }}>
            QChat Admin
          </Typography.Title>
          <Typography.Text type="secondary">
            Chỉ tài khoản có ít nhất một mục quản trị mới đăng nhập được.
          </Typography.Text>
        </Space>

        {error ? (
          <Typography.Paragraph type="danger">{error}</Typography.Paragraph>
        ) : null}

        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => void submit(values)}
        >
          <Form.Item
            name="identifier"
            label="QChat ID hoặc email"
            rules={[{ required: true, message: "Nhập QChat ID hoặc email." }]}
          >
            <Input autoComplete="username" autoFocus />
          </Form.Item>
          <Form.Item
            name="password"
            label="Mật khẩu"
            rules={[{ required: true, message: "Nhập mật khẩu." }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={busy}>
            Đăng nhập
          </Button>
        </Form>
      </Card>
    </div>
  );
}
