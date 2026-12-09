"use client";

/**
 * Money: the wallet summary, the wallet list (with a manual adjustment that
 * writes a transaction and an audit row) and the transaction ledger.
 *
 * Adjustments are the only write in this screen. The API takes an integer
 * amount and a note, refuses a debit larger than the balance, and records the
 * operator who did it.
 */

import {
  BankOutlined,
  PlusOutlined,
  SwapOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useState } from "react";

import {
  formatDate,
  formatMoney,
  legacy,
  message,
  params,
  useLoad,
  type PaymentSummary,
  type TransactionRow,
  type WalletRow,
} from "./api";
import {
  EmptyBlock,
  ErrorAlert,
  LoadingBlock,
  PanelTitle,
  StatusTag,
} from "./ui";

type Notify = (text: string, tone?: "ok" | "error") => void;

type WalletPage = {
  items: WalletRow[];
  total: number;
  page: number;
  pageSize: number;
};

type TransactionPage = {
  items: TransactionRow[];
  total: number;
  page: number;
  pageSize: number;
};

export function PaymentsPanel({ notify }: { notify: Notify }) {
  const summary = useLoad(() => legacy<PaymentSummary>("payments"), []);
  const [tab, setTab] = useState("wallets");

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <PanelTitle
          title="Thanh toán"
          hint="Số dư ví, dòng tiền hôm nay và các giao dịch gần nhất."
          extra={<Button onClick={summary.reload}>Làm mới</Button>}
        />
        {summary.error ? (
          <ErrorAlert error={summary.error} onRetry={summary.reload} />
        ) : null}
        {summary.loading && !summary.data ? <LoadingBlock /> : null}
        {summary.data ? (
          <Row gutter={[16, 16]}>
            <Col xs={12} lg={6}>
              <Statistic
                title="Tổng số dư"
                value={summary.data.summary.totalBalance}
                formatter={(value) => formatMoney(Number(value))}
                prefix={<BankOutlined />}
              />
            </Col>
            <Col xs={12} lg={6}>
              <Statistic
                title="Ví"
                value={summary.data.summary.wallets}
                prefix={<WalletOutlined />}
              />
            </Col>
            <Col xs={12} lg={6}>
              <Statistic
                title="Giao dịch"
                value={summary.data.summary.transactions}
                prefix={<SwapOutlined />}
              />
            </Col>
            <Col xs={12} lg={6}>
              <Statistic
                title="Phát sinh hôm nay"
                value={summary.data.summary.volumeToday}
                formatter={(value) => formatMoney(Number(value))}
              />
            </Col>
          </Row>
        ) : null}
      </Card>

      {summary.data &&
      (summary.data.summary.pendingTransfers > 0 ||
        summary.data.summary.pendingAmount > 0) ? (
        <Alert
          type="info"
          showIcon
          message={`${summary.data.summary.pendingTransfers} lệnh chuyển tiền đang chờ · ${formatMoney(
            summary.data.summary.pendingAmount,
          )}`}
        />
      ) : null}

      <Card>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: "wallets",
              label: "Ví",
              children: <Wallets notify={notify} />,
            },
            {
              key: "transactions",
              label: "Giao dịch",
              children: <Transactions />,
            },
          ]}
        />
      </Card>
    </Space>
  );
}

function Wallets({ notify }: { notify: Notify }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<WalletRow | null>(null);

  const list = useLoad(
    () =>
      legacy<WalletPage>(
        `payments/wallets${params({
          page,
          q: query.length > 0 ? query : undefined,
        })}`,
      ),
    [page, query],
  );

  async function adjust(values: { amount: number; note: string }) {
    if (!target) return;
    try {
      const result = await legacy<{ balance: number }>(
        `payments/wallets/${target.userId}/adjust`,
        { method: "POST", body: JSON.stringify(values) },
      );
      notify(`Đã điều chỉnh. Số dư mới: ${formatMoney(result.balance)}.`);
      setTarget(null);
      list.reload();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const columns: ColumnsType<WalletRow> = [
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
      title: "Số dư",
      dataIndex: "balance",
      width: 160,
      sorter: (left, right) => left.balance - right.balance,
      render: (balance: number) => (
        <Typography.Text strong>{formatMoney(balance)}</Typography.Text>
      ),
    },
    {
      title: "Bonus",
      dataIndex: "bonusGranted",
      width: 100,
      render: (granted: boolean) =>
        granted ? <Tag color="green">Đã nhận</Tag> : <Tag>Chưa</Tag>,
    },
    {
      title: "Tài khoản",
      dataIndex: "user",
      width: 120,
      render: (_: unknown, row: WalletRow) =>
        row.user.disabled ? <Tag color="red">Đã khoá</Tag> : <Tag color="green">Mở</Tag>,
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
      width: 120,
      render: (_, row) => (
        <Button
          size="small"
          icon={<PlusOutlined />}
          onClick={() => setTarget(row)}
        >
          Điều chỉnh
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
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
      </div>
      {list.error ? <ErrorAlert error={list.error} onRetry={list.reload} /> : null}
      <Table<WalletRow>
        rowKey="userId"
        size="middle"
        loading={list.loading && !list.data}
        scroll={{ x: "max-content" }}
        columns={columns}
        dataSource={list.data?.items ?? []}
        locale={{ emptyText: <EmptyBlock text="Không có ví nào." /> }}
        pagination={{
          current: page,
          pageSize: 20,
          total: list.data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
        }}
      />

      <Modal
        open={target !== null}
        title={`Điều chỉnh ví ${target?.user.qchatId ?? ""}`}
        onCancel={() => setTarget(null)}
        footer={null}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={(values) => void adjust(values)}>
          <Alert
            type="info"
            showIcon
            message={`Số dư hiện tại: ${formatMoney(target?.balance ?? 0)}`}
            style={{ marginBottom: 16 }}
          />
          <Form.Item
            name="amount"
            label="Số tiền (âm để trừ)"
            rules={[
              { required: true, message: "Nhập số tiền." },
              {
                validator: async (_, value) => {
                  if (typeof value !== "number" || value === 0)
                    throw new Error("Số tiền phải khác 0.");
                },
              },
            ]}
          >
            <InputNumber
              style={{ width: "100%" }}
              min={-50_000_000}
              max={50_000_000}
              step={1000}
            />
          </Form.Item>
          <Form.Item
            name="note"
            label="Lý do"
            rules={[{ required: true, min: 3, max: 200 }]}
          >
            <Input.TextArea rows={3} maxLength={200} showCount />
          </Form.Item>
          <Space>
            <Button type="primary" htmlType="submit">
              Xác nhận
            </Button>
            <Button onClick={() => setTarget(null)}>Huỷ</Button>
          </Space>
        </Form>
      </Modal>
    </Space>
  );
}

function Transactions() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const list = useLoad(
    () =>
      legacy<TransactionPage>(
        `payments/transactions${params({
          page,
          q: query.length > 0 ? query : undefined,
          kind: kind.length > 0 ? kind : undefined,
        })}`,
      ),
    [page, query, kind],
  );

  const columns: ColumnsType<TransactionRow> = [
    {
      title: "Người dùng",
      key: "user",
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <Typography.Text strong>
            {row.wallet.user.nickname}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.wallet.user.qchatId}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: "Số tiền",
      dataIndex: "amount",
      width: 140,
      sorter: (left, right) => left.amount - right.amount,
      render: (amount: number) => (
        <Typography.Text
          strong
          type={amount < 0 ? "danger" : "success"}
        >
          {amount > 0 ? "+" : ""}
          {formatMoney(amount)}
        </Typography.Text>
      ),
    },
    {
      title: "Loại",
      dataIndex: "kind",
      width: 150,
      render: (value: string) => <StatusTag status={value} />,
    },
    {
      title: "Đối tác",
      dataIndex: "peerName",
      width: 160,
      render: (value: string) => value || "—",
    },
    {
      title: "Ghi chú",
      dataIndex: "note",
      render: (value: string) => (
        <Typography.Paragraph
          style={{ margin: 0, maxWidth: 300 }}
          ellipsis={{ rows: 2, expandable: true, symbol: "mở" }}
        >
          {value || "—"}
        </Typography.Paragraph>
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
  ];

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <Space wrap style={{ justifyContent: "flex-end", width: "100%" }}>
        <Input
          allowClear
          value={kind}
          placeholder="Loại, ví dụ ADMIN_CREDIT"
          style={{ width: 220 }}
          onChange={(event) => {
            setPage(1);
            setKind(event.target.value.trim().toUpperCase());
          }}
        />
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
      </Space>
      {list.error ? <ErrorAlert error={list.error} onRetry={list.reload} /> : null}
      <Table<TransactionRow>
        rowKey="id"
        size="middle"
        loading={list.loading && !list.data}
        scroll={{ x: "max-content" }}
        columns={columns}
        dataSource={list.data?.items ?? []}
        locale={{ emptyText: <EmptyBlock text="Không có giao dịch nào." /> }}
        pagination={{
          current: page,
          pageSize: 20,
          total: list.data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
        }}
      />
    </Space>
  );
}
