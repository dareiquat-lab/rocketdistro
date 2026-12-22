import { neon } from "@neondatabase/serverless";
import type { Product, Order, OrderItem, Client, DashboardStats, Brand } from "@/types";
import { normalizeHeroText, type HeroText } from "@/lib/storefront";

export const sql = neon(
  process.env.DATABASE_URL ?? "postgresql://placeholder:placeholder@localhost/placeholder",
  { fetchOptions: { cache: "no-store" } }
);

const LOW_STOCK_THRESHOLD = parseInt(process.env.LOW_STOCK_THRESHOLD ?? "10");

// ─── Schema Ensurers ─────────────────────────────────────────────────────────

export async function ensureProductsTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      product_name TEXT NOT NULL,
      sku TEXT UNIQUE NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      price NUMERIC(10,2) NOT NULL DEFAULT 0,
      cost NUMERIC(10,2) NOT NULL DEFAULT 0,
      image_url TEXT,
      barcode TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_products_quantity ON products(quantity)`;
  // Drop legacy category column if it still exists from before category removal
  await sql`ALTER TABLE products DROP COLUMN IF EXISTS category`;
}

export async function ensureProductCostColumn() {
  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS cost NUMERIC(10,2) NOT NULL DEFAULT 0`;
}

export async function ensureClientsTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS clients (
      id SERIAL PRIMARY KEY,
      business_name TEXT NOT NULL,
      contact_name TEXT,
      phone TEXT,
      email TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      zip TEXT,
      client_type TEXT NOT NULL DEFAULT 'Retailer',
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

export async function ensureOrdersTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      order_number TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      client_id INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC)`;
}

export async function ensureOrderClientColumn() {
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_id INTEGER`;
}

export async function ensureOrderItemsTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS order_items (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      product_sku TEXT,
      quantity INTEGER NOT NULL DEFAULT 1,
      price NUMERIC(10,2) NOT NULL DEFAULT 0,
      cost NUMERIC(10,2) NOT NULL DEFAULT 0
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)`;
}

export async function ensureInvoiceActivityTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS invoice_activity (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      action_type TEXT NOT NULL CHECK (action_type IN ('printed','emailed')),
      performed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      recipient_email TEXT,
      notes TEXT
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_invoice_activity_order_id ON invoice_activity(order_id)`;
}

export async function ensureEmailLogTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS email_log (
      id SERIAL PRIMARY KEY,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      order_number TEXT,
      type TEXT NOT NULL,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      error TEXT,
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_email_log_sent_at ON email_log(sent_at DESC)`;
}

export async function logEmail(data: {
  order_id?: number | null;
  order_number?: string | null;
  type: string;
  to_email: string;
  subject: string;
  status: "sent" | "failed";
  error?: string | null;
}) {
  await ensureEmailLogTable();
  await sql`
    INSERT INTO email_log (order_id, order_number, type, to_email, subject, status, error)
    VALUES (${data.order_id ?? null}, ${data.order_number ?? null}, ${data.type}, ${data.to_email}, ${data.subject}, ${data.status}, ${data.error ?? null})
  `;
}

export async function getEmailLog(limit = 100) {
  await ensureEmailLogTable();
  const rows = await sql`
    SELECT * FROM email_log ORDER BY sent_at DESC LIMIT ${limit}
  `;
  return rows;
}

// ─── Order Number ─────────────────────────────────────────────────────────────

export async function generateOrderNumber(): Promise<string> {
  const now = new Date();
  const dateStr =
    now.getFullYear().toString() +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0");
  const prefix = `RD-${dateStr}-`;
  const rows = await sql`
    SELECT order_number FROM orders WHERE order_number LIKE ${prefix + "%"} ORDER BY order_number DESC LIMIT 1
  `.catch(() => []);
  if (rows.length === 0) {
    return `${prefix}0001`;
  }
  const last = rows[0].order_number as string;
  const lastNum = parseInt(last.replace(prefix, ""), 10);
  return `${prefix}${String(lastNum + 1).padStart(4, "0")}`;
}

// ─── Products ─────────────────────────────────────────────────────────────────

export async function getProducts(filters: {
  search?: string;
  brand?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  limit?: number;
  lowStock?: boolean;
}) {
  await ensureProductsTable();
  const {
    search = "",
    brand = "",
    sortDir = "asc",
    page = 1,
    limit = 25,
    lowStock = false,
  } = filters;

  const validSortColumns = ["product_name", "sku", "quantity", "price", "cost", "created_at", "updated_at"];
  const safeSort = validSortColumns.includes(filters.sortBy ?? "") ? filters.sortBy! : "created_at";
  const safeDir = sortDir === "desc" ? "DESC" : "ASC";
  const offset = (page - 1) * limit;
  const searchTerm = `%${search}%`;

  let rows: Record<string, unknown>[];
  let countRows: Record<string, unknown>[];

  if (lowStock) {
    rows = await sql`
      SELECT * FROM products
      WHERE quantity <= ${LOW_STOCK_THRESHOLD}
      AND (${brand} = '' OR brand = ${brand})
      AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm} OR barcode ILIKE ${searchTerm})
      ORDER BY quantity ASC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM products
      WHERE quantity <= ${LOW_STOCK_THRESHOLD}
      AND (${brand} = '' OR brand = ${brand})
      AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm} OR barcode ILIKE ${searchTerm})
    `;
  } else {
    if (safeSort === "created_at") {
      rows = await sql`
        SELECT * FROM products
        WHERE (${brand} = '' OR brand = ${brand})
        AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm} OR barcode ILIKE ${searchTerm})
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    } else if (safeDir === "DESC") {
      rows = await sql`
        SELECT * FROM products
        WHERE (${brand} = '' OR brand = ${brand})
        AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm} OR barcode ILIKE ${searchTerm})
        ORDER BY product_name DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
    } else {
      rows = await sql`
        SELECT * FROM products
        WHERE (${brand} = '' OR brand = ${brand})
        AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm} OR barcode ILIKE ${searchTerm})
        ORDER BY product_name ASC
        LIMIT ${limit} OFFSET ${offset}
      `;
    }
    countRows = await sql`
      SELECT COUNT(*) as count FROM products
      WHERE (${brand} = '' OR brand = ${brand})
      AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm} OR barcode ILIKE ${searchTerm})
    `;
  }

  const total = parseInt(String(countRows[0]?.count ?? "0"), 10);
  return { products: rows as unknown as Product[], total, pages: Math.ceil(total / limit) };
}

export async function getProductById(id: number): Promise<Product | null> {
  await ensureProductsTable();
  const rows = await sql`SELECT * FROM products WHERE id = ${id}`;
  return (rows[0] as Product) ?? null;
}

export async function getProductByBarcode(code: string): Promise<Product | null> {
  await ensureProductsTable();
  const rows = await sql`SELECT * FROM products WHERE barcode = ${code} OR sku = ${code} LIMIT 1`;
  return (rows[0] as Product) ?? null;
}

export async function getStorefrontProducts(filters: {
  search?: string;
  brand?: string;
  page?: number;
  limit?: number;
}) {
  await ensureProductsTable();
  await ensureProductBrandColumn();
  const { search = "", brand = "", page = 1, limit = 24 } = filters;
  const searchTerm = `%${search}%`;
  const offset = (page - 1) * limit;

  let rows: Record<string, unknown>[];
  let countRows: Record<string, unknown>[];

  if (brand) {
    rows = await sql`
      SELECT id, product_name, sku, quantity, price, image_url, notes, brand
      FROM products
      WHERE brand = ${brand}
      AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm})
      ORDER BY product_name ASC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM products
      WHERE brand = ${brand}
      AND (${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm})
    `;
  } else {
    rows = await sql`
      SELECT id, product_name, sku, quantity, price, image_url, notes, brand
      FROM products
      WHERE ${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm}
      ORDER BY product_name ASC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM products
      WHERE ${search} = '' OR product_name ILIKE ${searchTerm} OR sku ILIKE ${searchTerm}
    `;
  }

  const total = parseInt(String(countRows[0]?.count ?? "0"), 10);
  return { products: rows as Partial<Product>[], total, pages: Math.ceil(total / limit) };
}

export async function createProduct(data: {
  product_name: string;
  sku: string;
  quantity: number;
  price: number;
  cost: number;
  image_url?: string | null;
  barcode?: string | null;
  notes?: string | null;
  brand?: string | null;
}): Promise<Product> {
  await ensureProductsTable();
  await ensureProductBrandColumn();
  await ensureBrandsTable();
  const qty = Math.max(0, Math.round(Number(data.quantity) || 0));
  const cost = Number(data.cost) || 0;
  const price = Number(data.price) || 0;
  let imageUrl = data.image_url ?? null;
  if (!imageUrl && data.brand) {
    const brandRows = await sql`SELECT image_url FROM brands WHERE name = ${data.brand} LIMIT 1`;
    imageUrl = (brandRows[0]?.image_url as string | null) ?? null;
  }
  const rows = await sql`
    INSERT INTO products (product_name, sku, quantity, price, cost, image_url, barcode, notes, brand)
    VALUES (
      ${data.product_name}, ${data.sku}, ${qty}, ${price}, ${cost},
      ${imageUrl}, ${data.barcode ?? null}, ${data.notes ?? null}, ${data.brand ?? null}
    )
    RETURNING *
  `;
  return rows[0] as Product;
}

export async function updateProduct(id: number, data: Partial<{
  product_name: string;
  sku: string;
  quantity: number;
  price: number;
  cost: number;
  image_url: string | null;
  barcode: string | null;
  notes: string | null;
  brand: string | null;
}>): Promise<Product | null> {
  await ensureProductsTable();
  await ensureProductBrandColumn();
  const rows = await sql`
    UPDATE products SET
      product_name = COALESCE(${data.product_name ?? null}, product_name),
      sku = COALESCE(${data.sku ?? null}, sku),
      quantity = COALESCE(${data.quantity ?? null}, quantity),
      price = COALESCE(${data.price ?? null}, price),
      cost = COALESCE(${data.cost ?? null}, cost),
      image_url = CASE WHEN ${data.image_url !== undefined} THEN ${data.image_url ?? null} ELSE image_url END,
      barcode = CASE WHEN ${data.barcode !== undefined} THEN ${data.barcode ?? null} ELSE barcode END,
      notes = CASE WHEN ${data.notes !== undefined} THEN ${data.notes ?? null} ELSE notes END,
      brand = CASE WHEN ${data.brand !== undefined} THEN ${data.brand ?? null} ELSE brand END,
      updated_at = NOW()
    WHERE id = ${id}
    RETURNING *
  `;
  return (rows[0] as Product) ?? null;
}

export async function deleteProduct(id: number): Promise<void> {
  await ensureProductsTable();
  await sql`DELETE FROM products WHERE id = ${id}`;
}

export async function bulkDeleteProducts(ids: number[]): Promise<void> {
  await ensureProductsTable();
  if (ids.length === 0) return;
  await sql`DELETE FROM products WHERE id = ANY(${ids})`;
}

export async function bulkAssignBrand(ids: number[], brand: string | null): Promise<void> {
  await ensureProductsTable();
  if (ids.length === 0) return;
  await sql`UPDATE products SET brand = ${brand}, updated_at = NOW() WHERE id = ANY(${ids})`;
}

export async function getAllProductsForExport(brand?: string): Promise<Product[]> {
  await ensureProductsTable();
  const rows = brand
    ? await sql`SELECT * FROM products WHERE brand = ${brand} AND quantity > 0 ORDER BY product_name`
    : await sql`SELECT * FROM products ORDER BY product_name`;
  return rows as unknown as Product[];
}

// ─── Clients ──────────────────────────────────────────────────────────────────

export async function getClients(filters: {
  search?: string;
  clientType?: string;
  page?: number;
  limit?: number;
}) {
  await ensureClientsTable();
  const { search = "", clientType = "", page = 1, limit = 25 } = filters;
  const searchTerm = `%${search}%`;
  const offset = (page - 1) * limit;

  let rows: Record<string, unknown>[];
  let countRows: Record<string, unknown>[];

  if (clientType) {
    rows = await sql`
      SELECT * FROM clients
      WHERE client_type = ${clientType}
      AND (${search} = '' OR business_name ILIKE ${searchTerm} OR contact_name ILIKE ${searchTerm} OR phone ILIKE ${searchTerm})
      ORDER BY business_name ASC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM clients
      WHERE client_type = ${clientType}
      AND (${search} = '' OR business_name ILIKE ${searchTerm} OR contact_name ILIKE ${searchTerm} OR phone ILIKE ${searchTerm})
    `;
  } else {
    rows = await sql`
      SELECT * FROM clients
      WHERE ${search} = '' OR business_name ILIKE ${searchTerm} OR contact_name ILIKE ${searchTerm} OR phone ILIKE ${searchTerm}
      ORDER BY business_name ASC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM clients
      WHERE ${search} = '' OR business_name ILIKE ${searchTerm} OR contact_name ILIKE ${searchTerm} OR phone ILIKE ${searchTerm}
    `;
  }

  const total = parseInt(String(countRows[0]?.count ?? "0"), 10);
  return { clients: rows as unknown as Client[], total, pages: Math.ceil(total / limit) };
}

export async function getClientById(id: number): Promise<Client | null> {
  await ensureClientsTable();
  const rows = await sql`SELECT * FROM clients WHERE id = ${id}`;
  return (rows[0] as Client) ?? null;
}

export async function createClient(data: Partial<Client>): Promise<Client> {
  await ensureClientsTable();
  const rows = await sql`
    INSERT INTO clients (business_name, contact_name, phone, email, address, city, state, zip, client_type, notes)
    VALUES (${data.business_name ?? ""}, ${data.contact_name ?? null}, ${data.phone ?? null}, ${data.email ?? null}, ${data.address ?? null}, ${data.city ?? null}, ${data.state ?? null}, ${data.zip ?? null}, ${data.client_type ?? "Retailer"}, ${data.notes ?? null})
    RETURNING *
  `;
  return rows[0] as Client;
}

export async function updateClient(id: number, data: Partial<Client>): Promise<Client | null> {
  await ensureClientsTable();
  const rows = await sql`
    UPDATE clients SET
      business_name = COALESCE(${data.business_name ?? null}, business_name),
      contact_name = COALESCE(${data.contact_name ?? null}, contact_name),
      phone = COALESCE(${data.phone ?? null}, phone),
      email = COALESCE(${data.email ?? null}, email),
      address = COALESCE(${data.address ?? null}, address),
      city = COALESCE(${data.city ?? null}, city),
      state = COALESCE(${data.state ?? null}, state),
      zip = COALESCE(${data.zip ?? null}, zip),
      client_type = COALESCE(${data.client_type ?? null}, client_type),
      notes = COALESCE(${data.notes ?? null}, notes),
      updated_at = NOW()
    WHERE id = ${id}
    RETURNING *
  `;
  return (rows[0] as Client) ?? null;
}

export async function deleteClient(id: number): Promise<void> {
  await ensureClientsTable();
  await sql`DELETE FROM clients WHERE id = ${id}`;
}

export async function upsertClientFromOrder(data: {
  business_name?: string;
  contact_name?: string;
  phone?: string;
  email?: string;
  client_type?: string;
}): Promise<number | null> {
  if (!data.business_name && !data.phone && !data.contact_name) return null;
  await ensureClientsTable();
  const businessName = data.business_name || data.contact_name || "";
  if (!businessName) return null;

  let existing: Record<string, unknown>[] = [];
  if (data.phone) {
    existing = await sql`SELECT id FROM clients WHERE phone = ${data.phone} LIMIT 1`;
  }
  if (existing.length === 0 && businessName) {
    existing = await sql`SELECT id FROM clients WHERE LOWER(business_name) = LOWER(${businessName}) LIMIT 1`;
  }

  if (existing.length > 0) {
    const id = existing[0].id as number;
    await sql`
      UPDATE clients SET
        contact_name = COALESCE(${data.contact_name ?? null}, contact_name),
        phone = COALESCE(${data.phone ?? null}, phone),
        email = COALESCE(${data.email ?? null}, email),
        updated_at = NOW()
      WHERE id = ${id}
    `;
    return id;
  }

  const rows = await sql`
    INSERT INTO clients (business_name, contact_name, phone, email, client_type)
    VALUES (${businessName}, ${data.contact_name ?? null}, ${data.phone ?? null}, ${data.email ?? null}, ${data.client_type ?? "Retailer"})
    RETURNING id
  `;
  return rows[0]?.id as number;
}

// ─── Orders ───────────────────────────────────────────────────────────────────

export async function createOrder(data: {
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  notes?: string | null;
  client_id?: number | null;
  business_name?: string;
  items: {
    product_id?: number | null;
    product_name: string;
    product_sku?: string | null;
    quantity: number;
    price: number;
    cost?: number;
  }[];
}): Promise<Order> {
  await ensureOrdersTable();
  await ensureOrderItemsTable();
  await ensureClientsTable();

  let clientId = data.client_id ?? null;
  if (!clientId && (data.business_name || data.customer_name || data.customer_phone)) {
    clientId = await upsertClientFromOrder({
      business_name: data.business_name || data.customer_name,
      contact_name: data.customer_name,
      phone: data.customer_phone,
      email: data.customer_email,
    });
  }

  const orderNumber = await generateOrderNumber();
  const orderRows = await sql`
    INSERT INTO orders (order_number, customer_name, customer_phone, customer_email, notes, status, client_id)
    VALUES (${orderNumber}, ${data.customer_name}, ${data.customer_phone}, ${data.customer_email}, ${data.notes ?? null}, 'new', ${clientId})
    RETURNING *
  `;
  const order = orderRows[0] as Order;

  for (const item of data.items) {
    let cost = item.cost ?? 0;
    if (!cost && item.product_id) {
      const p = await sql`SELECT cost FROM products WHERE id = ${item.product_id}`;
      cost = parseFloat(String(p[0]?.cost ?? "0"));
    }
    await sql`
      INSERT INTO order_items (order_id, product_id, product_name, product_sku, quantity, price, cost)
      VALUES (${order.id}, ${item.product_id ?? null}, ${item.product_name}, ${item.product_sku ?? null}, ${item.quantity}, ${item.price}, ${cost})
    `;
  }

  return order;
}

export async function getOrders(filters: {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
}) {
  await ensureOrdersTable();
  await ensureOrderItemsTable();
  const { search = "", status = "", page = 1, limit = 25 } = filters;
  const searchTerm = `%${search}%`;
  const offset = (page - 1) * limit;

  let rows: Record<string, unknown>[];
  let countRows: Record<string, unknown>[];

  if (status) {
    rows = await sql`
      SELECT o.*,
        COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE o.status = ${status}
      AND (${search} = '' OR o.order_number ILIKE ${searchTerm} OR o.customer_name ILIKE ${searchTerm} OR o.customer_email ILIKE ${searchTerm} OR o.customer_phone ILIKE ${searchTerm})
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM orders o
      WHERE o.status = ${status}
      AND (${search} = '' OR o.order_number ILIKE ${searchTerm} OR o.customer_name ILIKE ${searchTerm} OR o.customer_email ILIKE ${searchTerm} OR o.customer_phone ILIKE ${searchTerm})
    `;
  } else {
    rows = await sql`
      SELECT o.*,
        COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE ${search} = '' OR o.order_number ILIKE ${searchTerm} OR o.customer_name ILIKE ${searchTerm} OR o.customer_email ILIKE ${searchTerm} OR o.customer_phone ILIKE ${searchTerm}
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    countRows = await sql`
      SELECT COUNT(*) as count FROM orders o
      WHERE ${search} = '' OR o.order_number ILIKE ${searchTerm} OR o.customer_name ILIKE ${searchTerm} OR o.customer_email ILIKE ${searchTerm} OR o.customer_phone ILIKE ${searchTerm}
    `;
  }

  const total = parseInt(String(countRows[0]?.count ?? "0"), 10);
  return { orders: rows as unknown as Order[], total, pages: Math.ceil(total / limit) };
}

export async function getOrderById(id: number): Promise<Order | null> {
  await ensureOrdersTable();
  await ensureOrderItemsTable();
  const rows = await sql`
    SELECT o.*,
      COALESCE(json_agg(
        json_build_object(
          'id', oi.id,
          'order_id', oi.order_id,
          'product_id', oi.product_id,
          'product_name', oi.product_name,
          'product_sku', oi.product_sku,
          'product_brand', p.brand,
          'quantity', oi.quantity,
          'price', oi.price,
          'cost', oi.cost
        )
      ) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE o.id = ${id}
    GROUP BY o.id
  `;
  return (rows[0] as Order) ?? null;
}

export async function getOrderByNumber(orderNumber: string): Promise<Order | null> {
  await ensureOrdersTable();
  await ensureOrderItemsTable();
  const rows = await sql`
    SELECT o.*,
      COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    WHERE o.order_number = ${orderNumber}
    GROUP BY o.id
  `;
  return (rows[0] as Order) ?? null;
}

export async function getOrdersByClientId(clientId: number): Promise<Order[]> {
  await ensureOrdersTable();
  await ensureOrderItemsTable();
  const rows = await sql`
    SELECT o.*,
      COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    WHERE o.client_id = ${clientId}
    GROUP BY o.id
    ORDER BY o.created_at DESC
  `;
  return rows as unknown as Order[];
}

export async function updateOrder(id: number, data: {
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string;
  notes?: string | null;
  status?: string;
  client_id?: number | null;
  items?: {
    product_id?: number | null;
    product_name: string;
    product_sku?: string | null;
    quantity: number;
    price: number;
    cost?: number;
  }[];
}): Promise<Order | null> {
  await ensureOrdersTable();
  await ensureOrderItemsTable();

  const beforeRows = await sql`SELECT status FROM orders WHERE id = ${id}`;
  const prevStatus = beforeRows[0]?.status as string | undefined;

  // Snapshot old items before any modifications so we can rebalance inventory correctly
  let oldItemsSnapshot: OrderItem[] = [];
  if (data.items && prevStatus === "completed") {
    const snap = await getOrderById(id);
    oldItemsSnapshot = snap?.items ?? [];
  }

  await sql`
    UPDATE orders SET
      customer_name = COALESCE(${data.customer_name ?? null}, customer_name),
      customer_phone = COALESCE(${data.customer_phone ?? null}, customer_phone),
      customer_email = COALESCE(${data.customer_email ?? null}, customer_email),
      notes = CASE WHEN ${data.notes !== undefined} THEN ${data.notes ?? null} ELSE notes END,
      status = COALESCE(${data.status ?? null}, status),
      client_id = CASE WHEN ${data.client_id !== undefined} THEN ${data.client_id ?? null} ELSE client_id END,
      updated_at = NOW()
    WHERE id = ${id}
  `;

  if (data.items) {
    await sql`DELETE FROM order_items WHERE order_id = ${id}`;
    for (const item of data.items) {
      let cost = item.cost ?? 0;
      if (!cost && item.product_id) {
        const p = await sql`SELECT cost FROM products WHERE id = ${item.product_id}`;
        cost = parseFloat(String(p[0]?.cost ?? "0"));
      }
      await sql`
        INSERT INTO order_items (order_id, product_id, product_name, product_sku, quantity, price, cost)
        VALUES (${id}, ${item.product_id ?? null}, ${item.product_name}, ${item.product_sku ?? null}, ${item.quantity}, ${item.price}, ${cost})
      `;
    }
  }

  const newStatus = data.status ?? prevStatus;

  // Completing a previously non-completed order → deduct new items from inventory
  if (newStatus === "completed" && prevStatus !== "completed") {
    const order = await getOrderById(id);
    for (const item of order?.items ?? []) {
      if (item.product_id) {
        await sql`
          UPDATE products
          SET quantity = GREATEST(0, quantity - ${item.quantity}),
              updated_at = NOW()
          WHERE id = ${item.product_id}
        `;
      }
    }
  }
  // Cancelling a completed order → restore the old items' inventory
  else if (newStatus === "cancelled" && prevStatus === "completed") {
    const itemsToRestore = data.items ? oldItemsSnapshot : (await getOrderById(id))?.items ?? [];
    for (const item of itemsToRestore) {
      if (item.product_id) {
        await sql`
          UPDATE products
          SET quantity = quantity + ${item.quantity},
              updated_at = NOW()
          WHERE id = ${item.product_id}
        `;
      }
    }
  }
  // Already-completed order with items changed → restore old quantities, deduct new quantities
  else if (data.items && prevStatus === "completed" && newStatus !== "cancelled") {
    for (const item of oldItemsSnapshot) {
      if (item.product_id) {
        await sql`
          UPDATE products
          SET quantity = quantity + ${item.quantity},
              updated_at = NOW()
          WHERE id = ${item.product_id}
        `;
      }
    }
    const updatedOrder = await getOrderById(id);
    for (const item of updatedOrder?.items ?? []) {
      if (item.product_id) {
        await sql`
          UPDATE products
          SET quantity = GREATEST(0, quantity - ${item.quantity}),
              updated_at = NOW()
          WHERE id = ${item.product_id}
        `;
      }
    }
  }

  return getOrderById(id);
}

export async function updateOrderStatus(id: number, status: string): Promise<void> {
  await updateOrder(id, { status });
}

export async function deleteOrder(id: number): Promise<void> {
  await ensureOrdersTable();
  await ensureOrderItemsTable();

  const order = await getOrderById(id);
  if (order?.status === "completed") {
    for (const item of order.items ?? []) {
      if (item.product_id) {
        await sql`
          UPDATE products
          SET quantity = quantity + ${item.quantity},
              updated_at = NOW()
          WHERE id = ${item.product_id}
        `;
      }
    }
  }

  await sql`DELETE FROM order_items WHERE order_id = ${id}`;
  await sql`DELETE FROM orders WHERE id = ${id}`;
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export async function getDashboardStats(): Promise<DashboardStats> {
  await ensureProductsTable();
  await ensureOrdersTable();
  await ensureOrderItemsTable();

  const [
    productCountRows,
    unitsRows,
    lowStockRows,
    recentRows,
    newOrdersRows,
    monthlyRows,
    clientCountRows,
    statusRows,
    recentOrderRows,
    activityOrders,
    activityProducts,
    activityInvoices,
  ] = await Promise.all([
    sql`SELECT COUNT(*) as count FROM products`.catch(() => [{ count: 0 }]),
    sql`SELECT COALESCE(SUM(quantity), 0) as total FROM products`.catch(() => [{ total: 0 }]),
    sql`SELECT COUNT(*) as count FROM products WHERE quantity <= ${LOW_STOCK_THRESHOLD}`.catch(() => [{ count: 0 }]),
    sql`SELECT * FROM products ORDER BY updated_at DESC LIMIT 5`.catch(() => []),
    sql`SELECT COUNT(*) as count FROM orders WHERE status = 'new'`.catch(() => [{ count: 0 }]),
    sql`
      SELECT
        COALESCE(SUM((oi.price - COALESCE(NULLIF(oi.cost, 0), 0)) * oi.quantity), 0) as profit,
        COALESCE(SUM(oi.price * oi.quantity), 0) as revenue
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE o.status = 'completed'
      AND DATE_TRUNC('month', o.created_at) = DATE_TRUNC('month', NOW())
    `.catch(() => [{ profit: 0, revenue: 0 }]),
    sql`SELECT COUNT(*) as count FROM clients`.catch(() => [{ count: 0 }]),
    sql`SELECT status, COUNT(*)::int as count FROM orders GROUP BY status`.catch(() => []),
    sql`
      SELECT o.id, o.order_number, o.customer_name, o.status, o.created_at,
        COALESCE(SUM(oi.price * oi.quantity), 0) as total
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      GROUP BY o.id, o.order_number, o.customer_name, o.status, o.created_at
      ORDER BY o.created_at DESC LIMIT 5
    `.catch(() => []),
    sql`
      SELECT 'order' as event_type, id, order_number as ref, customer_name as label,
             status as meta, created_at as ts, created_at
      FROM orders ORDER BY created_at DESC LIMIT 10
    `.catch(() => []),
    sql`
      SELECT 'product' as event_type, id, sku as ref, product_name as label,
             quantity::text as meta, updated_at as ts, created_at
      FROM products ORDER BY updated_at DESC LIMIT 10
    `.catch(() => []),
    sql`
      SELECT 'invoice' as event_type, id, COALESCE(invoice_number, '') as ref,
             supplier_name as label, total_amount::text as meta, created_at as ts, created_at
      FROM supplier_invoices ORDER BY created_at DESC LIMIT 5
    `.catch(() => []),
  ]);

  const recentActivity = [
    ...activityOrders,
    ...activityProducts,
    ...activityInvoices,
  ]
    .sort((a, b) => new Date(String(b.ts)).getTime() - new Date(String(a.ts)).getTime())
    .slice(0, 20);

  return {
    totalProducts: parseInt(String(productCountRows[0]?.count ?? "0"), 10),
    totalUnits: parseInt(String(unitsRows[0]?.total ?? "0"), 10),
    lowStockCount: parseInt(String(lowStockRows[0]?.count ?? "0"), 10),
    recentlyUpdated: recentRows as unknown as Product[],
    newOrdersCount: parseInt(String(newOrdersRows[0]?.count ?? "0"), 10),
    monthlyProfit: parseFloat(String(monthlyRows[0]?.profit ?? "0")),
    monthlyRevenue: parseFloat(String(monthlyRows[0]?.revenue ?? "0")),
    totalClients: parseInt(String(clientCountRows[0]?.count ?? "0"), 10),
    orderStatusBreakdown: statusRows as { status: string; count: number }[],
    recentOrders: recentOrderRows as { id: number; order_number: string; customer_name: string; status: string; created_at: string; total: number }[],
    recentActivity: recentActivity as unknown as import("@/types").ActivityItem[],
  };
}

// ─── Profit ───────────────────────────────────────────────────────────────────

export async function getProfitData(filters: { startDate?: string; endDate?: string }) {
  await ensureProductsTable();
  await ensureOrdersTable();
  await ensureOrderItemsTable();

  const { startDate, endDate } = filters;

  const [salesRows, inventoryRows, statsRows] = await Promise.all([
    startDate && endDate
      ? sql`
          SELECT
            oi.product_name, oi.product_sku,
            SUM(oi.quantity) as units_sold,
            SUM(oi.price * oi.quantity) as revenue,
            SUM((oi.price - COALESCE(NULLIF(oi.cost, 0), 0)) * oi.quantity) as profit
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          WHERE o.status = 'completed'
          AND o.created_at >= ${startDate}
          AND o.created_at <= ${endDate}
          GROUP BY oi.product_name, oi.product_sku
          ORDER BY profit DESC
        `.catch(() => [])
      : sql`
          SELECT
            oi.product_name, oi.product_sku,
            SUM(oi.quantity) as units_sold,
            SUM(oi.price * oi.quantity) as revenue,
            SUM((oi.price - COALESCE(NULLIF(oi.cost, 0), 0)) * oi.quantity) as profit
          FROM order_items oi
          JOIN orders o ON o.id = oi.order_id
          WHERE o.status = 'completed'
          GROUP BY oi.product_name, oi.product_sku
          ORDER BY profit DESC
        `.catch(() => []),
    sql`
      SELECT id, product_name, sku, quantity, price, cost,
        (price * quantity) as stock_value,
        ((price - cost) * quantity) as potential_profit,
        CASE WHEN price > 0 THEN ROUND(((price - cost) / price) * 100, 2) ELSE 0 END as margin_pct
      FROM products
      ORDER BY potential_profit DESC
    `.catch(() => []),
    startDate && endDate
      ? sql`
          SELECT
            COALESCE(SUM(oi.price * oi.quantity), 0) as revenue,
            COALESCE(SUM((oi.price - COALESCE(NULLIF(oi.cost, 0), 0)) * oi.quantity), 0) as profit,
            COALESCE(SUM(oi.quantity), 0) as units_sold,
            COUNT(DISTINCT o.id)::int as order_count
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.status = 'completed'
          AND o.created_at >= ${startDate}
          AND o.created_at <= ${endDate}
        `.catch(() => [{ revenue: 0, profit: 0, units_sold: 0, order_count: 0 }])
      : sql`
          SELECT
            COALESCE(SUM(oi.price * oi.quantity), 0) as revenue,
            COALESCE(SUM((oi.price - COALESCE(NULLIF(oi.cost, 0), 0)) * oi.quantity), 0) as profit,
            COALESCE(SUM(oi.quantity), 0) as units_sold,
            COUNT(DISTINCT o.id)::int as order_count
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.status = 'completed'
        `.catch(() => [{ revenue: 0, profit: 0, units_sold: 0, order_count: 0 }]),
  ]);

  const allTimeRows = await sql`
    SELECT
      COALESCE(SUM(oi.price * oi.quantity), 0) as revenue,
      COALESCE(SUM((oi.price - COALESCE(NULLIF(oi.cost, 0), 0)) * oi.quantity), 0) as profit
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status = 'completed'
  `.catch(() => [{ revenue: 0, profit: 0 }]);

  return {
    sales: salesRows,
    inventory: inventoryRows,
    stats: statsRows[0] ?? { revenue: 0, profit: 0, units_sold: 0, order_count: 0 },
    allTime: allTimeRows[0] ?? { revenue: 0, profit: 0 },
  };
}

// ─── Monthly Report ───────────────────────────────────────────────────────────

export async function getMonthlyReportData() {
  await ensureOrdersTable();
  await ensureOrderItemsTable();
  await ensureProductsTable();

  const [ordersRows, productsRows, statusRows, lowStockRows] = await Promise.all([
    sql`
      SELECT o.*,
        COALESCE(json_agg(oi.*) FILTER (WHERE oi.id IS NOT NULL), '[]') as items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE DATE_TRUNC('month', o.created_at) = DATE_TRUNC('month', NOW())
      GROUP BY o.id
      ORDER BY o.created_at DESC
    `.catch(() => []),
    sql`SELECT * FROM products ORDER BY product_name`.catch(() => []),
    sql`
      SELECT status, COUNT(*)::int as count,
        COALESCE(SUM(oi.price * oi.quantity), 0) as total_value
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      WHERE DATE_TRUNC('month', o.created_at) = DATE_TRUNC('month', NOW())
      GROUP BY o.status
    `.catch(() => []),
    sql`SELECT * FROM products WHERE quantity <= ${LOW_STOCK_THRESHOLD} ORDER BY quantity ASC`.catch(() => []),
  ]);

  return { orders: ordersRows, products: productsRows, statusBreakdown: statusRows, lowStock: lowStockRows };
}

// ─── Supplier Invoices ────────────────────────────────────────────────────────

export async function ensureSupplierInvoicesTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS supplier_invoices (
      id SERIAL PRIMARY KEY,
      invoice_number TEXT,
      supplier_name TEXT NOT NULL,
      invoice_date TEXT,
      total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
      notes TEXT,
      import_source TEXT NOT NULL DEFAULT 'excel',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_supplier_invoices_created_at ON supplier_invoices(created_at DESC)`;
}

export async function ensureSupplierInvoiceItemsTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS supplier_invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES supplier_invoices(id) ON DELETE CASCADE,
      product_name TEXT NOT NULL,
      quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
      unit_cost NUMERIC(10,2) NOT NULL DEFAULT 0
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_supplier_invoice_items_invoice_id ON supplier_invoice_items(invoice_id)`;
}

export async function ensureSupplierInvoiceItemsProductIdColumn() {
  await sql`ALTER TABLE supplier_invoice_items ADD COLUMN IF NOT EXISTS product_id INTEGER`;
  await sql`ALTER TABLE supplier_invoice_items ADD COLUMN IF NOT EXISTS was_created BOOLEAN NOT NULL DEFAULT false`;
}

export async function ensureSupplierInvoiceFileUrlColumn() {
  await sql`ALTER TABLE supplier_invoices ADD COLUMN IF NOT EXISTS file_url TEXT`;
}

export async function createSupplierInvoice(data: {
  invoice_number?: string | null;
  supplier_name: string;
  invoice_date?: string | null;
  total_amount: number;
  notes?: string | null;
  import_source?: string;
  file_url?: string | null;
  items: { product_name: string; quantity: number; unit_cost: number; product_id?: number | null; was_created?: boolean }[];
}) {
  await ensureSupplierInvoicesTable();
  await ensureSupplierInvoiceItemsTable();
  await ensureSupplierInvoiceFileUrlColumn();
  await ensureSupplierInvoiceItemsProductIdColumn();
  const rows = await sql`
    INSERT INTO supplier_invoices (invoice_number, supplier_name, invoice_date, total_amount, notes, import_source, file_url)
    VALUES (${data.invoice_number ?? null}, ${data.supplier_name || "Unknown Supplier"}, ${data.invoice_date ?? null}, ${data.total_amount}, ${data.notes ?? null}, ${data.import_source ?? "excel"}, ${data.file_url ?? null})
    RETURNING *
  `;
  const invoice = rows[0];
  for (const item of data.items) {
    await sql`
      INSERT INTO supplier_invoice_items (invoice_id, product_name, quantity, unit_cost, product_id, was_created)
      VALUES (${invoice.id as number}, ${item.product_name}, ${item.quantity}, ${item.unit_cost}, ${item.product_id ?? null}, ${item.was_created ?? false})
    `;
  }
  return invoice;
}

export async function undoSupplierInvoice(id: number) {
  await ensureSupplierInvoicesTable();
  await ensureSupplierInvoiceItemsTable();
  await ensureSupplierInvoiceItemsProductIdColumn();

  const items = await sql`SELECT * FROM supplier_invoice_items WHERE invoice_id = ${id}`;
  for (const item of items) {
    const productId = item.product_id as number | null;
    if (!productId) continue;
    if (item.was_created) {
      await sql`DELETE FROM products WHERE id = ${productId}`;
    } else {
      await sql`
        UPDATE products
        SET quantity = GREATEST(0, quantity - ${item.quantity as number}),
            updated_at = NOW()
        WHERE id = ${productId}
      `;
    }
  }

  await sql`DELETE FROM supplier_invoices WHERE id = ${id}`;
}

export async function deleteSupplierInvoice(id: number) {
  await ensureSupplierInvoicesTable();
  await sql`DELETE FROM supplier_invoices WHERE id = ${id}`;
}

export async function getSupplierInvoices(limit = 100) {
  await ensureSupplierInvoicesTable();
  await ensureSupplierInvoiceFileUrlColumn().catch(() => {});
  const rows = await sql`SELECT * FROM supplier_invoices ORDER BY created_at DESC LIMIT ${limit}`;
  return rows;
}

export async function getSupplierInvoiceById(id: number) {
  await ensureSupplierInvoicesTable();
  await ensureSupplierInvoiceItemsTable();
  await ensureSupplierInvoiceFileUrlColumn().catch(() => {});
  const rows = await sql`SELECT * FROM supplier_invoices WHERE id = ${id}`;
  if (!rows[0]) return null;
  const items = await sql`SELECT * FROM supplier_invoice_items WHERE invoice_id = ${id} ORDER BY id`;
  return { ...rows[0], items };
}

// ─── Invoice Activity ─────────────────────────────────────────────────────────

export async function logInvoiceActivity(data: {
  order_id: number;
  action_type: "printed" | "emailed";
  recipient_email?: string | null;
  notes?: string | null;
}) {
  await ensureInvoiceActivityTable();
  await sql`
    INSERT INTO invoice_activity (order_id, action_type, recipient_email, notes)
    VALUES (${data.order_id}, ${data.action_type}, ${data.recipient_email ?? null}, ${data.notes ?? null})
  `;
}

export async function getOrderActivity(orderId: number) {
  await ensureInvoiceActivityTable();
  const rows = await sql`
    SELECT * FROM invoice_activity WHERE order_id = ${orderId} ORDER BY performed_at DESC
  `;
  return rows;
}

// ─── Brands ───────────────────────────────────────────────────────────────────

export async function ensureBrandsTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS brands (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      image_url TEXT,
      description TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_brands_slug ON brands(slug)`;
}

export async function ensureProductBrandColumn() {
  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS brand TEXT`;
}

export function normalizeBrandName(raw: string): string {
  let s = raw.trim();
  s = s.replace(/\./g, " ");
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/^[,.\s]+|[,.\s]+$/g, "");
  s = s
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
  return s;
}

export function brandSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function getBrands(): Promise<Brand[]> {
  await ensureBrandsTable();
  const rows = await sql`SELECT * FROM brands ORDER BY name`;
  return rows as unknown as Brand[];
}

export async function getBrandWithProductCount(): Promise<(Brand & { product_count: number })[]> {
  await ensureBrandsTable();
  await ensureProductsTable();
  await ensureProductBrandColumn();
  const rows = await sql`
    SELECT b.*, COUNT(p.id)::int as product_count
    FROM brands b
    LEFT JOIN products p ON p.brand = b.name
    GROUP BY b.id
    ORDER BY b.name
  `;
  return rows as unknown as (Brand & { product_count: number })[];
}

export async function upsertBrand(rawName: string, imageUrl?: string | null): Promise<Brand> {
  await ensureBrandsTable();
  const name = normalizeBrandName(rawName);
  const slug = brandSlug(name);
  if (imageUrl != null) {
    const rows = await sql`
      INSERT INTO brands (name, slug, image_url)
      VALUES (${name}, ${slug}, ${imageUrl})
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        image_url = COALESCE(brands.image_url, EXCLUDED.image_url),
        updated_at = NOW()
      RETURNING *
    `;
    return rows[0] as Brand;
  } else {
    const rows = await sql`
      INSERT INTO brands (name, slug)
      VALUES (${name}, ${slug})
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        updated_at = NOW()
      RETURNING *
    `;
    return rows[0] as Brand;
  }
}

export async function updateBrand(
  id: number,
  data: Partial<{ name: string; image_url: string | null; description: string | null }>
): Promise<Brand | null> {
  await ensureBrandsTable();
  const slugVal = data.name ? brandSlug(normalizeBrandName(data.name)) : null;
  const rows = await sql`
    UPDATE brands SET
      name = COALESCE(${data.name ?? null}, name),
      slug = COALESCE(${slugVal}, slug),
      image_url = CASE WHEN ${data.image_url !== undefined} THEN ${data.image_url ?? null} ELSE image_url END,
      description = CASE WHEN ${data.description !== undefined} THEN ${data.description ?? null} ELSE description END,
      updated_at = NOW()
    WHERE id = ${id}
    RETURNING *
  `;
  return (rows[0] as Brand) ?? null;
}

export async function reassignBrandProducts(fromBrandId: number, toBrandId: number): Promise<void> {
  await ensureBrandsTable();
  await ensureProductsTable();
  await ensureProductBrandColumn();
  const [fromBrand, toBrand] = await Promise.all([
    sql`SELECT name FROM brands WHERE id = ${fromBrandId}`.then(r => r[0]),
    sql`SELECT name FROM brands WHERE id = ${toBrandId}`.then(r => r[0]),
  ]);
  if (!fromBrand || !toBrand) return;
  await sql`UPDATE products SET brand = ${toBrand.name}, updated_at = NOW() WHERE brand = ${fromBrand.name}`;
}

export async function deleteBrand(id: number): Promise<void> {
  await ensureBrandsTable();
  await sql`DELETE FROM brands WHERE id = ${id}`;
}

// Update all products in a brand that have no image yet to use the brand image.
export async function applyBrandImageToProducts(brandName: string, imageUrl: string): Promise<void> {
  await ensureProductsTable();
  await ensureProductBrandColumn();
  await sql`
    UPDATE products
    SET image_url = ${imageUrl}, updated_at = NOW()
    WHERE brand = ${brandName} AND (image_url IS NULL OR image_url = '')
  `;
}

// Backfill: for every brand that has an image, apply it to all products in that brand
// that still have no image. Safe to run multiple times.
export async function backfillBrandImagesToProducts(): Promise<number> {
  await ensureProductsTable();
  await ensureProductBrandColumn();
  await ensureBrandsTable();
  const rows = await sql`
    UPDATE products p
    SET image_url = b.image_url, updated_at = NOW()
    FROM brands b
    WHERE p.brand = b.name
      AND b.image_url IS NOT NULL
      AND b.image_url != ''
      AND (p.image_url IS NULL OR p.image_url = '')
    RETURNING p.id
  `;
  return rows.length;
}

// ─── Storefront Banners ───────────────────────────────────────────────────────
// At most one banner is active at a time. When none is active, the storefront
// renders the built-in default hero.

export type BannerPosition = "center" | "top" | "bottom";

export interface StorefrontBanner {
  id: number;
  image_url: string;
  alt_text: string;
  link_url: string | null;
  object_position: BannerPosition;
  is_active: boolean;
  created_at: string;
}

export async function ensureStorefrontBannersTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS storefront_banners (
      id SERIAL PRIMARY KEY,
      image_url TEXT NOT NULL,
      alt_text TEXT NOT NULL DEFAULT '',
      link_url TEXT,
      object_position TEXT NOT NULL DEFAULT 'center',
      is_active BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  // Guarantees at most one active banner at the database level
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_storefront_banners_one_active
    ON storefront_banners (is_active) WHERE is_active
  `;
}

export async function getActiveBanner(): Promise<StorefrontBanner | null> {
  await ensureStorefrontBannersTable();
  const rows = await sql`SELECT * FROM storefront_banners WHERE is_active LIMIT 1`;
  return (rows[0] as StorefrontBanner) ?? null;
}

export async function listBanners(): Promise<StorefrontBanner[]> {
  await ensureStorefrontBannersTable();
  const rows = await sql`SELECT * FROM storefront_banners ORDER BY created_at DESC`;
  return rows as StorefrontBanner[];
}

export async function createBanner(data: {
  image_url: string;
  alt_text?: string;
  link_url?: string | null;
  object_position?: BannerPosition;
  activate?: boolean;
}): Promise<StorefrontBanner> {
  await ensureStorefrontBannersTable();
  const rows = await sql`
    INSERT INTO storefront_banners (image_url, alt_text, link_url, object_position)
    VALUES (${data.image_url}, ${data.alt_text ?? ""}, ${data.link_url ?? null}, ${data.object_position ?? "center"})
    RETURNING *
  `;
  const banner = rows[0] as StorefrontBanner;
  if (data.activate) {
    await setActiveBanner(banner.id);
    banner.is_active = true;
  }
  return banner;
}

export async function updateBanner(id: number, data: {
  alt_text?: string;
  link_url?: string | null;
  object_position?: BannerPosition;
}): Promise<StorefrontBanner | null> {
  await ensureStorefrontBannersTable();
  const rows = await sql`
    UPDATE storefront_banners SET
      alt_text = COALESCE(${data.alt_text ?? null}, alt_text),
      link_url = CASE WHEN ${data.link_url !== undefined} THEN ${data.link_url ?? null} ELSE link_url END,
      object_position = COALESCE(${data.object_position ?? null}, object_position)
    WHERE id = ${id}
    RETURNING *
  `;
  return (rows[0] as StorefrontBanner) ?? null;
}

/** Pass null to revert the storefront to the default hero. */
export async function setActiveBanner(id: number | null): Promise<void> {
  await ensureStorefrontBannersTable();
  if (id === null) {
    await sql`UPDATE storefront_banners SET is_active = FALSE WHERE is_active`;
    return;
  }
  // Deactivate-then-activate in one transaction: the storefront never sees two
  // active banners, and the partial unique index is never violated mid-switch.
  await sql.transaction([
    sql`UPDATE storefront_banners SET is_active = FALSE WHERE is_active AND id <> ${id}`,
    sql`UPDATE storefront_banners SET is_active = TRUE WHERE id = ${id}`,
  ]);
}

export async function deleteBanner(id: number): Promise<StorefrontBanner | null> {
  await ensureStorefrontBannersTable();
  const rows = await sql`DELETE FROM storefront_banners WHERE id = ${id} RETURNING *`;
  return (rows[0] as StorefrontBanner) ?? null;
}

// ─── Storefront Settings (key/value) ──────────────────────────────────────────

export async function ensureStorefrontSettingsTable() {
  await sql`
    CREATE TABLE IF NOT EXISTS storefront_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

export async function getStorefrontSetting<T>(key: string): Promise<T | null> {
  await ensureStorefrontSettingsTable();
  const rows = await sql`SELECT value FROM storefront_settings WHERE key = ${key}`;
  return (rows[0]?.value as T) ?? null;
}

export async function setStorefrontSetting(key: string, value: unknown): Promise<void> {
  await ensureStorefrontSettingsTable();
  await sql`
    INSERT INTO storefront_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(value)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `;
}

export async function deleteStorefrontSetting(key: string): Promise<void> {
  await ensureStorefrontSettingsTable();
  await sql`DELETE FROM storefront_settings WHERE key = ${key}`;
}

const HERO_TEXT_KEY = "hero_text";

export async function getHeroText(): Promise<HeroText> {
  return normalizeHeroText(await getStorefrontSetting<Partial<HeroText>>(HERO_TEXT_KEY));
}

export async function setHeroText(text: HeroText): Promise<void> {
  await setStorefrontSetting(HERO_TEXT_KEY, text);
}

export async function resetHeroText(): Promise<void> {
  await deleteStorefrontSetting(HERO_TEXT_KEY);
}
