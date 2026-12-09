"use client";

/**
 * Generic database browser.
 *
 * Every table in the schema is reachable here, including the ones that do not
 * have a business screen yet. The catalogue, the field types and the accepted
 * keys all come from `GET /api/admin/v1/admin/data`, so nothing is duplicated
 * in the browser:
 *
 * - secret columns never appear (the API does not select them);
 * - the append-only audit tables render without edit or delete;
 * - a row is addressed by one of the unique keys the API lists, normally the
 *   primary key;
 * - every value is sent in the shape the API expects and the API coerces it
 *   again before Prisma sees it.
 *
 * The screen is deliberately dense: it is an operator tool, not a product page.
 */

import {
  DatabaseOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useMemo, useState } from "react";

import {
  message,
  params,
  v1,
  type DataPage,
  type FieldMeta,
  type ModelMeta,
  type WritableField,
} from "./api";
import {
  EmptyBlock,
  ErrorAlert,
  LoadingBlock,
  PanelTitle,
  SectionTag,
  plain,
} from "./ui";

type Notify = (text: string, tone?: "ok" | "error") => void;
type Row = Record<string, unknown>;

const PAGE = 50;

function isLong(field: { type: string; list: boolean }) {
  return field.type === "Json" || field.list;
}

/** Turn a stored value into what an antd input can hold. */
function toFormValue(field: FieldMeta | WritableField, value: unknown) {
  if (value === null || value === undefined) return undefined;
  if (field.list || field.type === "Json") return JSON.stringify(value);
  if (field.type === "DateTime") return String(value);
  return value;
}

/** Turn a form value back into the JSON the API expects. */
function fromFormValue(
  field: FieldMeta | WritableField,
  value: unknown,
): unknown {
  if (value === undefined) return undefined;
  if (field.list || field.type === "Json") {
    if (typeof value === "string") {
      const text = value.trim();
      return text === "" ? (field.list ? [] : null) : JSON.parse(text);
    }
    return value;
  }
  if (field.type === "DateTime")
    return typeof value === "string" && value !== ""
      ? new Date(value).toISOString()
      : null;
  return value;
}

function ValueInput({
  field,
}: {
  field: FieldMeta | WritableField;
}) {
  const enums = "enumValues" in field ? field.enumValues : [];
  if (field.type === "Boolean")
    return (
      <Select
        options={[
          { value: true, label: "true" },
          { value: false, label: "false" },
        ]}
      />
    );
  if (enums.length > 0)
    return (
      <Select
        allowClear
        options={enums.map((value) => ({ value, label: value }))}
      />
    );
  if (field.type === "Int" || field.type === "Float")
    return <InputNumber style={{ width: "100%" }} />;
  if (isLong(field))
    return (
      <Input.TextArea
        rows={3}
        style={{ fontFamily: "monospace", fontSize: 12 }}
        placeholder={field.list ? '["a","b"]' : "{}"}
      />
    );
  if (field.type === "DateTime")
    return <Input placeholder="2026-01-31T12:00:00.000Z" />;
  return <Input />;
}

export function DataPanel({ notify }: { notify: Notify }) {
  const [models, setModels] = useState<ModelMeta[] | null>(null);
  const [catalogueError, setCatalogueError] = useState("");
  const [model, setModel] = useState<string>("");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [pageData, setPageData] = useState<DataPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const result = await v1<{ models: ModelMeta[] }>("admin/data");
        setModels(result.models);
        setModel((current) => current || result.models[0]?.model || "");
      } catch (cause) {
        setCatalogueError(message(cause));
      }
    })();
  }, []);

  async function load() {
    if (!model) return;
    setLoading(true);
    setError("");
    try {
      setPageData(
        await v1<DataPage>(
          `admin/data/${encodeURIComponent(model)}${params({
            take: PAGE,
            skip: page * PAGE,
            q: query || undefined,
          })}`,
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
  }, [model, page, query]);

  const selected = models?.find((entry) => entry.model === model) ?? null;

  const searchable = useMemo(
    () =>
      selected?.fields.filter(
        (field) =>
          field.type === "String" && !field.list && !field.id,
      ) ?? [],
    [selected],
  );

  const columns: ColumnsType<Row> = useMemo(() => {
    const fields = selected?.fields ?? [];
    const base: ColumnsType<Row> = fields.map((field) => ({
      title: (
        <Space direction="vertical" size={0}>
          <span>{field.name}</span>
          <Typography.Text type="secondary" style={{ fontSize: 10 }}>
            {field.type}
            {field.list ? "[]" : ""}
          </Typography.Text>
        </Space>
      ),
      dataIndex: field.name,
      key: field.name,
      ellipsis: !isLong(field),
      render: (value: unknown) =>
        isLong(field) ? (
          <Typography.Text
            style={{ fontSize: 12, fontFamily: "monospace" }}
            ellipsis={{ tooltip: plain(value) }}
          >
            {plain(value)}
          </Typography.Text>
        ) : (
          <span style={{ fontSize: 12 }}>{plain(value)}</span>
        ),
    }));
    if (!selected?.readOnly)
      base.push({
        title: "",
        key: "actions",
        width: 120,
        fixed: "right",
        render: (_, row) => (
          <Space size={4}>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => setEditing(row)}
            >
              Sửa
            </Button>
            <Popconfirm
              title="Xoá dòng này?"
              description="Hành động không thể hoàn tác."
              okButtonProps={{ danger: true }}
              onConfirm={() => void remove(row)}
            >
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </Space>
        ),
      });
    return base;
    // `remove` closes over the current page and filter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, page, query]);

  async function remove(row: Row) {
    if (!selected) return;
    const where = Object.fromEntries(
      selected.keyFields.map((name) => [name, row[name]]),
    );
    try {
      await v1(`admin/data/${encodeURIComponent(selected.model)}`, {
        method: "DELETE",
        body: JSON.stringify({ where }),
      });
      notify(`Đã xoá dòng trong ${selected.model}.`);
      await load();
    } catch (cause) {
      notify(message(cause), "error");
    }
  }

  const groups = useMemo(() => {
    const bySection = new Map<string, ModelMeta[]>();
    for (const entry of models ?? []) {
      const list = bySection.get(entry.section) ?? [];
      list.push(entry);
      bySection.set(entry.section, list);
    }
    return [...bySection.entries()].map(([section, entries]) => ({
      label: section,
      title: section,
      options: entries.map((entry) => ({
        value: entry.model,
        label: `${entry.model}${entry.readOnly ? " · chỉ đọc" : ""}`,
      })),
    }));
  }, [models]);

  if (catalogueError)
    return <ErrorAlert error={catalogueError} onRetry={() => location.reload()} />;

  return (
    <Card>
      <PanelTitle
        title={
          <Space>
            <DatabaseOutlined />
            Dữ liệu
          </Space>
        }
        hint="Xem và sửa mọi bảng. Cột mật khẩu/token bị ẩn và không thể ghi; bảng nhật ký chỉ đọc."
        extra={
          <>
            <Select
              showSearch
              value={model || undefined}
              style={{ width: 320 }}
              placeholder="Chọn bảng"
              loading={!models}
              options={groups}
              onChange={(value) => {
                setModel(value);
                setPage(0);
                setSearch("");
                setQuery("");
              }}
            />
            <Button
              icon={<ReloadOutlined />}
              onClick={() => void load()}
            >
              Làm mới
            </Button>
          </>
        }
      />

      {!models ? <LoadingBlock /> : null}

      {selected ? (
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Space wrap>
            <SectionTag section={selected.section} />
            {selected.readOnly ? <Tag color="red">Chỉ đọc</Tag> : null}
            {selected.canCreate ? (
              <Tag color="green">Tạo được</Tag>
            ) : (
              <Tag>Tạo bị tắt</Tag>
            )}
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Khoá: {selected.keyFields.join(" + ") || "—"}
            </Typography.Text>
          </Space>

          <Space wrap style={{ width: "100%", justifyContent: "space-between" }}>
            <Input.Search
              allowClear
              value={search}
              prefix={<SearchOutlined />}
              placeholder={
                searchable.length > 0
                  ? `Tìm trong ${searchable
                      .slice(0, 3)
                      .map((field) => field.name)
                      .join(", ")}…`
                  : "Bảng này không có cột chuỗi để tìm"
              }
              enterButton="Tìm"
              style={{ width: 420 }}
              disabled={searchable.length === 0}
              onChange={(event) => setSearch(event.target.value)}
              onSearch={(value) => {
                setPage(0);
                setQuery(value.trim());
              }}
            />
            <Space>
              {selected.canCreate && !selected.readOnly ? (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setCreating(true)}
                >
                  Thêm dòng
                </Button>
              ) : null}
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {pageData?.total ?? 0} dòng
              </Typography.Text>
            </Space>
          </Space>

          {error ? <ErrorAlert error={error} onRetry={load} /> : null}

          <Table<Row>
            rowKey={(row) =>
              selected.keyFields.map((name) => String(row[name])).join(":") ||
              JSON.stringify(row)
            }
            size="small"
            loading={loading}
            columns={columns}
            dataSource={pageData?.rows ?? []}
            scroll={{ x: "max-content" }}
            locale={{
              emptyText: <EmptyBlock text="Bảng chưa có dòng nào." />,
            }}
            pagination={{
              current: page + 1,
              pageSize: PAGE,
              total: pageData?.total ?? 0,
              showSizeChanger: false,
              onChange: (value) => setPage(value - 1),
            }}
          />
        </Space>
      ) : null}

      {selected && editing ? (
        <EditModal
          model={selected}
          row={editing}
          onClose={() => setEditing(null)}
          notify={notify}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : null}

      {selected && creating ? (
        <CreateModal
          model={selected}
          onClose={() => setCreating(false)}
          notify={notify}
          onSaved={async () => {
            setCreating(false);
            await load();
          }}
        />
      ) : null}
    </Card>
  );
}

function EditModal({
  model,
  row,
  onClose,
  notify,
  onSaved,
}: {
  model: ModelMeta;
  row: Row;
  onClose: () => void;
  notify: Notify;
  onSaved: () => Promise<void>;
}) {
  const [form] = Form.useForm<Row>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keyFields = new Set(model.keyFields);

  useEffect(() => {
    const values: Row = {};
    for (const field of model.fields) {
      if (field.updatedAt) continue;
      values[field.name] = toFormValue(field, row[field.name]);
    }
    form.setFieldsValue(values);
  }, [form, model, row]);

  async function submit() {
    const values = await form.validateFields();
    const data: Row = {};
    for (const field of model.fields) {
      if (field.updatedAt || keyFields.has(field.name)) continue;
      const value = fromFormValue(field, values[field.name]);
      if (value === undefined) continue;
      // A required field cleared in the form must not become null.
      if (value === null && field.required) continue;
      data[field.name] = value;
    }
    const where = Object.fromEntries(
      model.keyFields.map((name) => [name, row[name]]),
    );
    setBusy(true);
    setError("");
    try {
      await v1(`admin/data/${encodeURIComponent(model.model)}`, {
        method: "PATCH",
        body: JSON.stringify({ where, data }),
      });
      notify(`Đã cập nhật ${model.model}.`);
      await onSaved();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      width={720}
      title={`Sửa ${model.model}`}
      okText="Lưu"
      cancelText="Huỷ"
      okButtonProps={{ loading: busy }}
      onOk={() => void submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      {error ? <ErrorAlert error={error} /> : null}
      <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
        Khoá: {model.keyFields.join(" + ") || "—"}. Trường khoá không sửa được.
      </Typography.Paragraph>
      <Form form={form} layout="vertical">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: 12,
          }}
        >
          {model.fields
            .filter((field) => !field.updatedAt)
            .map((field) => (
              <Form.Item
                key={field.name}
                name={field.name}
                label={
                  <Space size={4}>
                    <span>{field.name}</span>
                    <Typography.Text type="secondary" style={{ fontSize: 10 }}>
                      {field.type}
                    </Typography.Text>
                  </Space>
                }
                rules={
                  field.required && !keyFields.has(field.name)
                    ? [{ required: true, message: "Bắt buộc." }]
                    : undefined
                }
              >
                <ValueInput field={field} />
              </Form.Item>
            ))}
        </div>
      </Form>
    </Modal>
  );
}

function CreateModal({
  model,
  onClose,
  notify,
  onSaved,
}: {
  model: ModelMeta;
  onClose: () => void;
  notify: Notify;
  onSaved: () => Promise<void>;
}) {
  const [form] = Form.useForm<Row>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fields = model.fields.filter(
    (field) => !field.id && !field.updatedAt && field.name !== "seq",
  );

  async function submit() {
    const values = await form.validateFields();
    const data: Row = {};
    for (const field of fields) {
      const value = fromFormValue(field, values[field.name]);
      if (value === undefined) continue;
      data[field.name] = value;
    }
    setBusy(true);
    setError("");
    try {
      await v1(`admin/data/${encodeURIComponent(model.model)}`, {
        method: "POST",
        body: JSON.stringify({ data }),
      });
      notify(`Đã thêm dòng vào ${model.model}.`);
      await onSaved();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      width={720}
      title={`Thêm ${model.model}`}
      okText="Tạo"
      cancelText="Huỷ"
      okButtonProps={{ loading: busy }}
      onOk={() => void submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Alert
        type="info"
        showIcon
        message="Giá trị có mặc định trong schema có thể để trống."
        style={{ marginBottom: 16 }}
      />
      {error ? <ErrorAlert error={error} /> : null}
      <Form form={form} layout="vertical">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
            gap: 12,
          }}
        >
          {fields.map((field) => (
            <Form.Item
              key={field.name}
              name={field.name}
              label={
                <Space size={4}>
                  <span>{field.name}</span>
                  <Typography.Text type="secondary" style={{ fontSize: 10 }}>
                    {field.type}
                    {field.hasDefault ? " · mặc định" : ""}
                  </Typography.Text>
                </Space>
              }
              rules={
                field.required && !field.hasDefault
                  ? [{ required: true, message: "Bắt buộc." }]
                  : undefined
              }
            >
              <ValueInput field={{ ...field, enumValues: [] }} />
            </Form.Item>
          ))}
        </div>
      </Form>
    </Modal>
  );
}
