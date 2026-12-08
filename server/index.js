const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const {
  db,
  nowVN,
  todayVN,
  hashPassword,
  verifyPassword,
  getDefaultPermissionsForRole,
  parseUserPermissions,
  logAudit,
  createNotification,
  notifyUsersList,
  notifyApprovers,
  notifyAllActiveUsers,
  getPumpSpecHint,
  getTowerDimensionHint
} = require('./db');
const { parseCatalogExcelFile, buildCatalogExcelBuffer } = require('./excel');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || undefined;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const SECURITY_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer'
};

// Bảo vệ chống dò mật khẩu đăng nhập (tối đa 8 lần sai / 15 phút theo IP thật)
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;
const loginFailMap = new Map();

function getClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  if (cfIp) return String(cfIp).trim();
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const rec = loginFailMap.get(ip);
  if (!rec) return { blocked: false };
  if (now - rec.firstAt > LOGIN_ATTEMPT_WINDOW_MS) {
    loginFailMap.delete(ip);
    return { blocked: false };
  }
  if (rec.count >= LOGIN_MAX_FAILS) {
    const remainMin = Math.max(1, Math.ceil((LOGIN_ATTEMPT_WINDOW_MS - (now - rec.firstAt)) / 60000));
    return { blocked: true, remainMin };
  }
  return { blocked: false };
}

function recordLoginFailure(ip) {
  const now = Date.now();
  const rec = loginFailMap.get(ip);
  if (!rec || now - rec.firstAt > LOGIN_ATTEMPT_WINDOW_MS) {
    loginFailMap.set(ip, { count: 1, firstAt: now });
  } else {
    rec.count += 1;
  }
}

function clearLoginFailure(ip) {
  loginFailMap.delete(ip);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sanitizeUser(userRow) {
  if (!userRow) return null;
  const permissions = parseUserPermissions(userRow);
  return {
    id: userRow.id,
    username: userRow.username,
    full_name: userRow.full_name,
    email: userRow.email || '',
    phone: userRow.phone || '',
    role: userRow.role,
    title_vi: userRow.title_vi || '',
    title_jp: userRow.title_jp || '',
    is_active: Number(userRow.is_active ?? 1),
    last_login: userRow.last_login || null,
    created_at: userRow.created_at || null,
    permissions
  };
}

function getAuthenticatedUser(req, parsedUrl) {
  let token = '';
  const authHeader = req.headers['authorization'] || '';
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (parsedUrl && parsedUrl.searchParams.get('token')) {
    token = parsedUrl.searchParams.get('token').trim();
  }

  if (token) {
    const sess = db.prepare(`
      SELECT * FROM sessions WHERE token = ? AND expires_at > datetime('now', '+7 hours')
    `).get(token);
    if (sess) {
      const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(sess.user_id);
      if (user) return { user, permissions: parseUserPermissions(user), token };
    }
  }

  return null;
}

function formatModelRow(row, includeCost) {
  let specs = {};
  try {
    specs = row.specs_json ? JSON.parse(row.specs_json) : {};
  } catch {}
  const item = {
    ...row,
    specs
  };
  if (!includeCost) {
    item.tower_cost = null;
    item.fan_cost = null;
    item.pump_cost = null;
    item.panel_cost = null;
    item.stage_cost = null;
    item.mgmt_cost = null;
    item.total_cost = null;
  }
  return item;
}

function formatEquipRow(row, includeCost) {
  const item = { ...row };
  if (!includeCost) {
    item.cost_price = null;
  }
  return item;
}

function formatQuoteRow(row, includeCost) {
  if (!row) return null;
  let sections = [];
  let terms = {};
  try { sections = JSON.parse(row.sections_json || '[]'); } catch {}
  try { terms = JSON.parse(row.terms_json || '{}'); } catch {}
  if (!includeCost) {
    sections = sections.map(sec => ({
      ...sec,
      items: (sec.items || []).map(it => {
        let maskedCompBreakdown = it.component_breakdown;
        if (maskedCompBreakdown && typeof maskedCompBreakdown === 'object') {
          maskedCompBreakdown = {};
          Object.keys(it.component_breakdown).forEach(k => {
            maskedCompBreakdown[k] = { ...it.component_breakdown[k], cost: null };
          });
        }
        return {
          ...it,
          cost_price: null,
          breakdown: (it.breakdown || []).map(b => ({ ...b, cost: null })),
          ...(maskedCompBreakdown ? { component_breakdown: maskedCompBreakdown } : {})
        };
      })
    }));
  }
  const mgmtFeePct = (terms && terms.mgmt_fee_percent !== undefined)
    ? Number(terms.mgmt_fee_percent)
    : (row.mgmt_fee_percent !== undefined ? Number(row.mgmt_fee_percent) : 5);
  let createdByName = '';
  if (row.created_by) {
    try {
      const creatorRow = db.prepare('SELECT full_name FROM users WHERE username = ?').get(row.created_by);
      if (creatorRow && creatorRow.full_name) createdByName = creatorRow.full_name;
    } catch {}
  }
  const resolvedPic = resolveQuotePicInfo(row);
  return {
    ...row,
    created_by_name: createdByName,
    pic_username: resolvedPic.username,
    edit_version: Number(row.edit_version || 1),
    updated_by: row.updated_by || '',
    updated_by_name: row.updated_by_name || '',
    approval_type: row.approval_type || '',
    is_deleted: Number(row.is_deleted || 0),
    deleted_by: row.deleted_by || '',
    deleted_by_name: row.deleted_by_name || '',
    deleted_at: row.deleted_at || '',
    cancelled_by: row.cancelled_by || '',
    cancelled_by_name: row.cancelled_by_name || '',
    cancelled_at: row.cancelled_at || '',
    cancelled_reason: row.cancelled_reason || '',
    sent_at: row.sent_at || '',
    sent_date: row.sent_date || '',
    sent_method: row.sent_method || '',
    sent_by: row.sent_by || '',
    director_edit_mode: Number(row.director_edit_mode || 0),
    director_edited_by: row.director_edited_by || '',
    director_edited_by_name: row.director_edited_by_name || '',
    director_edited_at: row.director_edited_at || '',
    previous_pic_username: row.previous_pic_username || '',
    previous_pic_name: row.previous_pic_name || '',
    mgmt_fee_percent: mgmtFeePct,
    subtotal_cost: includeCost ? row.subtotal_cost : null,
    sections,
    terms: { ...terms, mgmt_fee_percent: mgmtFeePct }
  };
}

function isBasicFlow(quoteOrBody) {
  return String(quoteOrBody?.flow_type || '').toLowerCase() === 'basic';
}

// Quyền thao tác theo PIC: xác định chính xác tài khoản PIC hiện tại của báo giá
function resolveQuotePicInfo(row) {
  if (!row) return { username: '', full_name: '' };
  const explicitUser = String(row.pic_username || '').trim().toLowerCase();
  if (explicitUser) {
    try {
      const u = db.prepare('SELECT username, full_name FROM users WHERE LOWER(username) = ?').get(explicitUser);
      if (u) return { username: u.username.toLowerCase(), full_name: u.full_name || row.pic_name || u.username };
    } catch {}
    return { username: explicitUser, full_name: String(row.pic_name || explicitUser).trim() };
  }
  const picNameRaw = String(row.pic_name || '').trim().toLowerCase();
  if (picNameRaw) {
    try {
      const allUsers = db.prepare('SELECT username, full_name FROM users').all();
      const exact = allUsers.find(u => String(u.full_name || '').trim().toLowerCase() === picNameRaw);
      if (exact) return { username: exact.username.toLowerCase(), full_name: exact.full_name };
      const fuzzy = allUsers.find(u => {
        const fn = String(u.full_name || '').trim().toLowerCase();
        return fn && (picNameRaw.includes(fn) || fn.includes(picNameRaw));
      });
      if (fuzzy) return { username: fuzzy.username.toLowerCase(), full_name: fuzzy.full_name };
    } catch {}
  }
  const fallbackUser = String(row.created_by || '').trim().toLowerCase();
  return { username: fallbackUser, full_name: String(row.pic_name || fallbackUser || '—').trim() };
}

function isCurrentUserPic(row, currentUser) {
  if (!row || !currentUser || !currentUser.username) return false;
  const pic = resolveQuotePicInfo(row);
  return Boolean(pic.username && pic.username === String(currentUser.username).trim().toLowerCase());
}

function buildNotPicBlock(row, actionDesc = 'chỉnh sửa, lưu hoặc gửi duyệt') {
  const pic = resolveQuotePicInfo(row);
  const picLabel = pic.full_name
    ? `${pic.full_name}${pic.username ? ` (@${pic.username})` : ''}`
    : (pic.username ? `@${pic.username}` : 'PIC hiện tại');
  return {
    status: 403,
    code: 'NOT_QUOTE_PIC',
    pic_username: pic.username,
    pic_name: pic.full_name,
    error: `Quyền thao tác thuộc về PIC hiện tại: ${picLabel}. Người tạo gốc hoặc tài khoản không phải PIC không có quyền ${actionDesc} báo giá này.`
  };
}

function canUserAccessQuote(row, currentUser, perms) {
  if (!row || !currentUser) return false;
  if (perms?.canViewAllQuotes) return true;
  if (isCurrentUserPic(row, currentUser)) return true;
  if (row.created_by === currentUser.username) return true;
  if (row.previous_pic_username && row.previous_pic_username === currentUser.username) return true;
  const fullName = String(currentUser.full_name || '').trim().toLowerCase();
  if (fullName && String(row.pic_name || '').toLowerCase().includes(fullName)) return true;
  return false;
}

// Mã 26: Chuẩn hóa Địa điểm giao hàng (Dropdown 3 lựa chọn + kiểm tra bắt buộc)
const DELIVERY_PLACE_PRESETS = {
  kyowa_factory: {
    vi: 'Nhà máy Kyowa',
    jp: '協和化工ベトナム工場渡し'
  },
  construction_site: {
    vi: 'Tại chân công trình',
    jp: '工事現場で引き渡し'
  }
};

function normalizeDeliveryPlaceTerms(termsObj = {}) {
  const t = (termsObj && typeof termsObj === 'object') ? { ...termsObj } : {};
  const hasExplicitType = Object.prototype.hasOwnProperty.call(t, 'delivery_place_type');
  let type = String(t.delivery_place_type || '').trim();
  let vi = String(t.delivery_place_vi || '').trim();
  let jp = String(t.delivery_place_jp || '').trim();

  if (!hasExplicitType) {
    // Tương thích dữ liệu báo giá cũ chưa có delivery_place_type
    const lowerVi = vi.toLowerCase();
    if (!vi) {
      type = '';
    } else if (lowerVi === 'nhà máy kyowa' || lowerVi.includes('nhà máy kyowa')) {
      type = 'kyowa_factory';
    } else if (lowerVi === 'tại chân công trình' || lowerVi === 'tại công trình') {
      type = 'construction_site';
    } else {
      type = 'other';
    }
  }

  if (type === 'kyowa_factory') {
    vi = DELIVERY_PLACE_PRESETS.kyowa_factory.vi;
    jp = DELIVERY_PLACE_PRESETS.kyowa_factory.jp;
  } else if (type === 'construction_site') {
    vi = DELIVERY_PLACE_PRESETS.construction_site.vi;
    jp = DELIVERY_PLACE_PRESETS.construction_site.jp;
  } else if (type === 'other') {
    // Khi chọn Khác, không giữ lại text tiếng Nhật của 2 lựa chọn chuẩn cũ
    if (!jp || jp === DELIVERY_PLACE_PRESETS.construction_site.jp || jp === DELIVERY_PLACE_PRESETS.kyowa_factory.jp) {
      jp = vi;
    }
  } else {
    type = '';
    vi = '';
    jp = '';
  }

  t.delivery_place_type = type;
  t.delivery_place_vi = vi;
  t.delivery_place_jp = jp;

  const validForSave = Boolean(type && vi);
  const saveCode = !validForSave
    ? (type === 'other' ? 'DELIVERY_PLACE_CUSTOM_REQUIRED' : 'DELIVERY_PLACE_REQUIRED')
    : '';
  const saveError = !validForSave
    ? (type === 'other'
      ? 'Bạn đã chọn Địa điểm giao hàng "Khác", bắt buộc nhập nội dung địa điểm giao hàng trước khi lưu.'
      : 'Vui lòng chọn Địa điểm giao hàng (Nhà máy Kyowa / Tại chân công trình / Khác) trước khi lưu hoặc gửi duyệt.')
    : '';
  const validForExport = Boolean(type && vi);
  const exportError = validForExport
    ? ''
    : 'Vui lòng chọn Địa điểm giao hàng (Nhà máy Kyowa / Tại chân công trình / Khác) trước khi xuất PDF hoặc Excel.';

  return { type, vi, jp, terms: t, validForSave, saveCode, saveError, validForExport, exportError };
}

function fmtVndServer(val) {
  return Math.round(Number(val || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' đ';
}

const DIFF_ENUM_LABELS = {
  flow_type: { basic: 'Báo giá căn bản', detailed: 'Báo giá chính thức' },
  stamp_type: { longan: 'Mộc Long An', tayninh: 'Mộc Tây Ninh', none: 'Không đóng dấu' },
  mgmt_fee_mode: { separate_to_b: 'Tách riêng sang mục Khác', included_in_a: 'Gộp trong mục Sản xuất' },
  price_display_mode: {
    itemized: 'Chi tiết từng thiết bị',
    per_section: '1 giá từng hệ',
    single_total: '1 giá tổng',
    custom_groups: 'Gộp nhóm linh hoạt'
  },
  spec_detail_level: { basic: 'Cơ bản (Gọn)', detailed: 'Chi tiết (Đầy đủ)' }
};

// Mã 25(4) + Toàn bộ báo giá: Ghi lại TẤT CẢ các thay đổi trước và sau theo cấu trúc rõ ràng
function buildQuotationStructuredDiff(existingRow, nextData) {
  const entries = [];
  const fmtEnum = (dict, v) => {
    const s = String(v ?? '').trim();
    return (dict && dict[s]) ? dict[s] : (s || '(trống)');
  };
  const addField = (group, field, beforeVal, afterVal, opts = {}) => {
    if (opts.isMoney) {
      const bNum = Math.round(Number(beforeVal || 0));
      const aNum = Math.round(Number(afterVal || 0));
      if (bNum !== aNum) {
        entries.push({ group, field, type: 'changed', before: fmtVndServer(bNum), after: fmtVndServer(aNum) });
      }
      return;
    }
    if (opts.isBool) {
      const bBool = Boolean(beforeVal);
      const aBool = Boolean(afterVal);
      if (bBool !== aBool) {
        entries.push({
          group,
          field,
          type: 'changed',
          before: bBool ? (opts.trueLabel || 'Bật') : (opts.falseLabel || 'Tắt'),
          after: aBool ? (opts.trueLabel || 'Bật') : (opts.falseLabel || 'Tắt')
        });
      }
      return;
    }
    if (opts.isNum) {
      const bNum = Number(beforeVal ?? 0);
      const aNum = Number(afterVal ?? 0);
      if (bNum !== aNum) {
        const suf = opts.suffix || '';
        entries.push({ group, field, type: 'changed', before: `${bNum}${suf}`, after: `${aNum}${suf}` });
      }
      return;
    }
    const bs = opts.enumMap ? fmtEnum(opts.enumMap, beforeVal) : String(beforeVal ?? '').trim();
    const as = opts.enumMap ? fmtEnum(opts.enumMap, afterVal) : String(afterVal ?? '').trim();
    if (bs !== as) {
      entries.push({ group, field, type: 'changed', before: bs || '(trống)', after: as || '(trống)' });
    }
  };

  // 1. Thông tin hành chính & Biểu mẫu
  addField('Thông tin chung', 'Số báo giá', existingRow.quote_number, nextData.quote_number);
  addField('Thông tin chung', 'Ngày báo giá', existingRow.quote_date, nextData.quote_date);
  addField('Thông tin chung', 'Loại báo giá', existingRow.flow_type, nextData.flow_type, { enumMap: DIFF_ENUM_LABELS.flow_type });
  addField('Thông tin chung', 'Tiêu đề biểu mẫu', existingRow.doc_title, nextData.doc_title);
  addField('Thông tin chung', 'Thời gian đặt hàng (ngày)', existingRow.lead_time_days, nextData.lead_time_days, { isNum: true, suffix: ' ngày' });
  addField('Thông tin chung', 'Ghi chú thời gian đặt hàng', existingRow.lead_time_note, nextData.lead_time_note);
  addField('Thông tin chung', 'Địa chỉ nhà máy KKVN', existingRow.kkvn_address, nextData.kkvn_address);
  addField('Thông tin chung', 'Con dấu sử dụng', existingRow.stamp_type, nextData.stamp_type, { enumMap: DIFF_ENUM_LABELS.stamp_type });
  addField('Thông tin chung', 'Người duyệt', existingRow.approver_name, nextData.approver_name);
  addField('Thông tin chung', 'SĐT Người duyệt', existingRow.approver_phone, nextData.approver_phone);
  addField('Thông tin chung', 'Người phụ trách (PIC)', existingRow.pic_name, nextData.pic_name);
  addField('Thông tin chung', 'SĐT Người phụ trách (PIC)', existingRow.pic_phone, nextData.pic_phone);
  addField('Thông tin chung', 'Tên người ký bản in', existingRow.signer_name, nextData.signer_name);
  addField('Thông tin chung', 'Ghi chú nội bộ', existingRow.internal_notes, nextData.internal_notes);

  // 2. Thông tin Khách hàng & Dự án
  addField('Khách hàng & Dự án', 'Tên công ty Khách hàng', existingRow.customer_name, nextData.customer_name);
  addField('Khách hàng & Dự án', 'Địa chỉ Khách hàng', existingRow.customer_address, nextData.customer_address);
  addField('Khách hàng & Dự án', 'SĐT Khách hàng', existingRow.customer_phone, nextData.customer_phone);
  addField('Khách hàng & Dự án', 'Người liên hệ (KH)', existingRow.customer_contact, nextData.customer_contact);
  addField('Khách hàng & Dự án', 'Tên Dự án', existingRow.project_name, nextData.project_name);
  addField('Khách hàng & Dự án', 'Nơi lắp đặt', existingRow.install_location, nextData.install_location);

  // 3. Thiết lập Giá, Phí, VAT & Hiển thị
  let oldTerms = {};
  try { oldTerms = JSON.parse(existingRow.terms_json || '{}'); } catch {}
  const newTerms = nextData.terms || {};
  addField('Giá, Phí & Hiển thị', 'Phương án phí QL/TK', existingRow.mgmt_fee_mode, nextData.mgmt_fee_mode, { enumMap: DIFF_ENUM_LABELS.mgmt_fee_mode });
  addField('Giá, Phí & Hiển thị', 'Tỷ lệ phí QL/TK', oldTerms.mgmt_fee_percent ?? 5, newTerms.mgmt_fee_percent ?? 5, { isNum: true, suffix: '%' });
  addField('Giá, Phí & Hiển thị', 'Tự động tính phí QL/TK', oldTerms.auto_calc_mgmt !== false, newTerms.auto_calc_mgmt !== false, { isBool: true });
  addField('Giá, Phí & Hiển thị', 'Cách hiển thị giá', oldTerms.price_display_mode || 'itemized', newTerms.price_display_mode || 'itemized', { enumMap: DIFF_ENUM_LABELS.price_display_mode });
  addField('Giá, Phí & Hiển thị', 'Mức thông số kỹ thuật', oldTerms.spec_detail_level || 'detailed', newTerms.spec_detail_level || 'detailed', { enumMap: DIFF_ENUM_LABELS.spec_detail_level });
  addField('Giá, Phí & Hiển thị', 'Thuế suất VAT', existingRow.vat_percent ?? 0, nextData.vat_percent ?? 0, { isNum: true, suffix: '%' });
  addField('Giá, Phí & Hiển thị', 'Nhãn tổng trước thuế', oldTerms.total_label_before_tax || '', newTerms.total_label_before_tax || '');

  // 4. Điều kiện thương mại (Ghi chú ① → ⑦)
  const oldDp = normalizeDeliveryPlaceTerms(oldTerms);
  const newDp = normalizeDeliveryPlaceTerms(newTerms);
  addField('Điều kiện thương mại', '① Thời hạn báo giá', oldTerms.validity_days ?? 30, newTerms.validity_days ?? 30, { isNum: true, suffix: ' ngày' });
  const oldDpText = oldDp.vi ? (oldDp.jp && oldDp.jp !== oldDp.vi ? `${oldDp.vi} (${oldDp.jp})` : oldDp.vi) : '';
  const newDpText = newDp.vi ? (newDp.jp && newDp.jp !== newDp.vi ? `${newDp.vi} (${newDp.jp})` : newDp.vi) : '';
  addField('Điều kiện thương mại', '② Địa điểm giao hàng', oldDpText, newDpText);
  addField('Điều kiện thương mại', '③ Thời gian giao hàng', oldTerms.delivery_days ?? 180, newTerms.delivery_days ?? 180, { isNum: true, suffix: ' ngày' });
  addField('Điều kiện thương mại', '④ Thời hạn bảo hành', oldTerms.warranty_months ?? 12, newTerms.warranty_months ?? 12, { isNum: true, suffix: ' tháng' });
  addField('Điều kiện thương mại', '⑤ Ghi chú phạm vi (LĐ/VC)', oldTerms.note_5_vi || '', newTerms.note_5_vi || '');
  addField('Điều kiện thương mại', '⑤ Tô đỏ ghi chú', Boolean(oldTerms.note_5_highlight), Boolean(newTerms.note_5_highlight), { isBool: true, trueLabel: 'Có tô đỏ', falseLabel: 'Thường' });
  const oldPay = (Array.isArray(oldTerms.payment_lines) ? oldTerms.payment_lines : []).map(x => String(x || '').trim()).filter(Boolean).join('\n');
  const newPay = (Array.isArray(newTerms.payment_lines) ? newTerms.payment_lines : []).map(x => String(x || '').trim()).filter(Boolean).join('\n');
  addField('Điều kiện thương mại', '⑥ Phương pháp thanh toán', oldPay, newPay);
  addField('Điều kiện thương mại', '⑦ Tên tài khoản NH', oldTerms.bank_account_name_vi || '', newTerms.bank_account_name_vi || '');
  addField('Điều kiện thương mại', '⑦ Số tài khoản NH', oldTerms.bank_account_no || '', newTerms.bank_account_no || '');
  addField('Điều kiện thương mại', '⑦ Ngân hàng', oldTerms.bank_name_vi || '', newTerms.bank_name_vi || '');

  // 5. Khu vực / Nhóm & Chi tiết từng Hạng mục
  let oldSections = [];
  try { oldSections = JSON.parse(existingRow.sections_json || '[]'); } catch {}
  const newSections = Array.isArray(nextData.sections) ? nextData.sections : [];

  const secMap = (secs) => {
    const m = new Map();
    secs.forEach((s, si) => {
      const k = String(s.id || `sec-idx-${si}`);
      m.set(k, { sec: s, idx: si, title: String(s.title || s.code || `Nhóm #${si + 1}`).trim() });
    });
    return m;
  };
  const oldSecMap = secMap(oldSections);
  const newSecMap = secMap(newSections);

  for (const [sk, ns] of newSecMap.entries()) {
    if (!oldSecMap.has(sk)) {
      entries.push({
        group: 'Khu vực / Nhóm',
        field: ns.title,
        type: 'added',
        before: '',
        after: `Thêm mới khu vực (${(ns.sec.items || []).length} hạng mục)`
      });
    } else {
      const os = oldSecMap.get(sk);
      if (os.title !== ns.title) {
        entries.push({ group: 'Khu vực / Nhóm', field: 'Đổi tên khu vực', type: 'changed', before: os.title, after: ns.title });
      }
      if (Boolean(os.sec.showSubtotal) !== Boolean(ns.sec.showSubtotal)) {
        entries.push({
          group: `Khu vực · ${ns.title}`,
          field: 'Hiện dòng Cộng nhóm',
          type: 'changed',
          before: os.sec.showSubtotal ? 'Có hiện' : 'Ẩn',
          after: ns.sec.showSubtotal ? 'Có hiện' : 'Ẩn'
        });
      }
      if (String(os.sec.subtotalLabel || '').trim() !== String(ns.sec.subtotalLabel || '').trim()) {
        entries.push({
          group: `Khu vực · ${ns.title}`,
          field: 'Nhãn dòng Cộng nhóm',
          type: 'changed',
          before: String(os.sec.subtotalLabel || '').trim() || '(trống)',
          after: String(ns.sec.subtotalLabel || '').trim() || '(trống)'
        });
      }
    }
  }
  for (const [sk, os] of oldSecMap.entries()) {
    if (!newSecMap.has(sk)) {
      entries.push({
        group: 'Khu vực / Nhóm',
        field: os.title,
        type: 'removed',
        before: `Đã xóa khu vực (${(os.sec.items || []).length} hạng mục)`,
        after: ''
      });
    }
  }

  const fmtSubLines = (arr) => (Array.isArray(arr) ? arr : [])
    .map(sl => [String(sl?.text || '').trim(), String(sl?.right_text || '').trim(), String(sl?.remark || '').trim()].filter(Boolean).join(' · '))
    .filter(Boolean);

  const flattenItems = (secs) => {
    const map = new Map();
    secs.forEach((s, si) => {
      const secTitle = String(s.title || s.code || `Nhóm #${si + 1}`).trim();
      (s.items || []).forEach((it, ii) => {
        const key = String(it.id || `${si}-${ii}-${it.name_vi || it.name_jp || ''}`);
        const compKeys = it.component_breakdown && typeof it.component_breakdown === 'object'
          ? Object.entries(it.component_breakdown).map(([ck, cv]) => `${cv?.shortLabel || ck}:${cv?.included !== false ? 'Bật' : 'Tắt'}`).join(', ')
          : '';
        map.set(key, {
          secTitle,
          stt: String(it.stt ?? '').trim(),
          name_jp: String(it.name_jp || '').trim(),
          name_vi: String(it.name_vi || '').trim(),
          displayName: String(it.name_vi || it.name_jp || `Mục #${ii + 1}`).trim(),
          specs_text: String(it.specs_text || '').trim(),
          unit: String(it.unit || '').trim(),
          qty: Number(it.quantity ?? 1),
          base_price: Math.round(Number(it.base_price || 0)),
          adjustment: Number(it.adjustment ?? 1),
          unit_price: Math.round(Number(it.unit_price || 0)),
          total_price: Math.round(Number(it.total_price || 0)),
          remark: String(it.remark || '').trim(),
          merge_group: String(it.merge_group || '').trim(),
          included: it.included !== false,
          isHeader: it.item_type === 'system_header',
          sub_lines: fmtSubLines(it.sub_lines),
          comp_state: compKeys
        });
      });
    });
    return map;
  };

  const oldMap = flattenItems(oldSections);
  const newMap = flattenItems(newSections);

  for (const [k, nw] of newMap.entries()) {
    if (!oldMap.has(k)) {
      const desc = nw.isHeader
        ? `Tiêu đề hệ [${nw.stt}] ${nw.displayName}`
        : `SL: ${nw.qty} ${nw.unit} · Đơn giá: ${fmtVndServer(nw.unit_price)} · Thành tiền: ${fmtVndServer(nw.total_price)}${nw.specs_text ? ` · TS: ${nw.specs_text}` : ''}`;
      entries.push({
        group: `Hạng mục · ${nw.secTitle}`,
        field: nw.displayName,
        type: 'added',
        before: '',
        after: desc
      });
    } else {
      const od = oldMap.get(k);
      const itemPrefix = `Hạng mục · ${nw.secTitle}`;
      const pushSub = (propLabel, b, a) => {
        entries.push({
          group: itemPrefix,
          field: `${nw.displayName} → ${propLabel}`,
          type: 'changed',
          before: b,
          after: a
        });
      };
      if (od.secTitle !== nw.secTitle) pushSub('Thuộc khu vực', od.secTitle, nw.secTitle);
      if (od.stt !== nw.stt) pushSub('STT', od.stt || '(trống)', nw.stt || '(trống)');
      if (od.included !== nw.included) pushSub('Trạng thái báo giá', od.included ? 'Có báo giá' : 'Không báo giá', nw.included ? 'Có báo giá' : 'Không báo giá');
      if (od.name_vi !== nw.name_vi) pushSub('Tên tiếng Việt', od.name_vi || '(trống)', nw.name_vi || '(trống)');
      if (od.name_jp !== nw.name_jp) pushSub('Tên tiếng Nhật', od.name_jp || '(trống)', nw.name_jp || '(trống)');
      if (od.specs_text !== nw.specs_text) pushSub('Thông số kỹ thuật', od.specs_text || '(trống)', nw.specs_text || '(trống)');
      if (od.unit !== nw.unit) pushSub('Đơn vị', od.unit || '(trống)', nw.unit || '(trống)');
      if (!nw.isHeader) {
        if (od.qty !== nw.qty) pushSub('Số lượng', String(od.qty), String(nw.qty));
        if (od.base_price !== nw.base_price) pushSub('Giá cơ bản (Base)', fmtVndServer(od.base_price), fmtVndServer(nw.base_price));
        if (Math.abs(od.adjustment - nw.adjustment) > 0.0001) pushSub('Hệ số giá', `×${od.adjustment}`, `×${nw.adjustment}`);
        if (od.unit_price !== nw.unit_price) pushSub('Đơn giá', fmtVndServer(od.unit_price), fmtVndServer(nw.unit_price));
        if (od.total_price !== nw.total_price) pushSub('Thành tiền', fmtVndServer(od.total_price), fmtVndServer(nw.total_price));
      }
      if (od.remark !== nw.remark) pushSub('Ghi chú / Xuất xứ', od.remark || '(trống)', nw.remark || '(trống)');
      if (od.merge_group !== nw.merge_group) pushSub('Nhóm gộp', od.merge_group || '(không gộp)', nw.merge_group || '(không gộp)');
      if (od.comp_state !== nw.comp_state) pushSub('Cấu phần gói tháp', od.comp_state || '(trống)', nw.comp_state || '(trống)');
      const oldSubStr = od.sub_lines.join('\n');
      const newSubStr = nw.sub_lines.join('\n');
      if (oldSubStr !== newSubStr) {
        pushSub('Mô tả chi tiết / Dòng con', oldSubStr || '(trống)', newSubStr || '(trống)');
      }
    }
  }
  for (const [k, od] of oldMap.entries()) {
    if (!newMap.has(k)) {
      entries.push({
        group: `Hạng mục · ${od.secTitle}`,
        field: od.displayName,
        type: 'removed',
        before: od.isHeader ? `Tiêu đề hệ [${od.stt}]` : `SL: ${od.qty} ${od.unit} · Thành tiền: ${fmtVndServer(od.total_price)}`,
        after: ''
      });
    }
  }

  // 6. Tổng hợp tiền
  addField('Tổng hợp giá trị', 'Tổng trước thuế', existingRow.subtotal_before_tax, nextData.subtotal_before_tax, { isMoney: true });
  addField('Tổng hợp giá trị', 'Thuế VAT', existingRow.vat_amount, nextData.vat_amount, { isMoney: true });
  addField('Tổng hợp giá trị', 'Tổng cộng sau thuế', existingRow.total_after_tax, nextData.total_after_tax, { isMoney: true });

  const lines = entries.map(e => {
    if (e.type === 'added') return `+ Thêm ${e.field}: ${e.after}`;
    if (e.type === 'removed') return `- Xóa ${e.field}: ${e.before}`;
    return `${e.field}: ${e.before} → ${e.after}`;
  });
  return { entries, lines };
}

// Mã 21 & Mã 17: Chặn ghi tập trung trên server (đã xóa mềm, đã hủy, đã thay thế, đã duyệt/đã gửi)
function getQuoteWriteBlock(row, options = {}) {
  if (!row) return { status: 404, code: 'NOT_FOUND', error: 'Không tìm thấy báo giá.' };
  if (Number(row.is_deleted || 0) === 1) {
    const actor = row.deleted_by_name || row.deleted_by || 'Quản trị viên';
    const at = row.deleted_at || row.updated_at || '';
    return {
      status: 410,
      code: 'QUOTE_DELETED',
      actor_name: actor,
      at,
      error: `Báo giá ${row.quote_number} đã bị xóa bởi ${actor}${at ? ` lúc ${at}` : ''}. Mọi thao tác chỉnh sửa, lưu, gửi duyệt và In/PDF đều bị chặn.`
    };
  }
  if (row.status === 'cancelled') {
    const actor = row.cancelled_by_name || row.cancelled_by || 'Quản trị viên';
    const at = row.cancelled_at || row.updated_at || '';
    const reason = row.cancelled_reason || '';
    return {
      status: 403,
      code: 'QUOTE_CANCELLED',
      actor_name: actor,
      at,
      reason,
      error: `Báo giá ${row.quote_number} đã bị hủy bởi ${actor}${at ? ` lúc ${at}` : ''}${reason ? ` (Lý do: ${reason})` : ''}. Mọi thao tác chỉnh sửa và In/PDF đều bị chặn.`
    };
  }
  if (row.status === 'superseded') {
    return {
      status: 403,
      code: 'QUOTE_SUPERSEDED',
      error: `Báo giá ${row.quote_number} đã chuyển sang trạng thái "Đã thay thế" bởi phiên bản mới hơn và chỉ được phép xem (chỉ đọc).`
    };
  }
  if (options.allowApprovedToSent) {
    if (row.status === 'sent') {
      return {
        status: 403,
        code: 'QUOTE_LOCKED',
        error: `Báo giá ${row.quote_number} đã gửi khách hàng nên đã khóa hoàn toàn (kể cả Admin). Vui lòng tạo Phiên bản mới (Revision +1).`
      };
    }
    if (row.status === 'approved' && options.nextStatus !== 'sent') {
      return {
        status: 403,
        code: 'QUOTE_LOCKED',
        error: `Báo giá ${row.quote_number} đã được phê duyệt nên đã khóa chỉnh sửa (kể cả Admin). Chỉ có thể đánh dấu Đã gửi KH, Hủy (kèm lý do), hoặc tạo Phiên bản mới (Revision +1).`
      };
    }
    if (row.status === 'pending_approval' && !['approved', 'rejected', 'draft'].includes(options.nextStatus)) {
      return {
        status: 403,
        code: 'QUOTE_PENDING_LOCKED',
        error: `Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn`
      };
    }
  } else {
    if (row.status === 'pending_approval') {
      // Mã 24: Khi Chờ duyệt, server từ chối mọi thao tác sửa/thêm/xóa nội dung (kể cả Admin)
      return {
        status: 403,
        code: 'QUOTE_PENDING_LOCKED',
        error: `Đang chờ Giám đốc duyệt. Muốn sửa, bấm Rút về Đang soạn`
      };
    }
    if (row.status === 'approved' || row.status === 'sent') {
      return {
        status: 403,
        code: 'QUOTE_LOCKED',
        error: `Báo giá ${row.quote_number} đã được phê duyệt / gửi khách hàng nên đã khóa chỉnh sửa (kể cả Admin). Vui lòng tạo Phiên bản mới (Revision +1) nếu cần điều chỉnh.`
      };
    }
  }
  return null;
}

// Mã 21(5) & Mã 22: Server kiểm soát nghiêm ngặt quyền xuất file PDF/Excel/Word/In
function getQuoteExportBlock(row) {
  if (!row) return { status: 404, code: 'NOT_FOUND', error: 'Không tìm thấy báo giá.' };
  if (Number(row.is_deleted || 0) === 1) {
    const actor = row.deleted_by_name || row.deleted_by || 'Quản trị viên';
    const at = row.deleted_at || row.updated_at || '';
    return {
      status: 410,
      code: 'QUOTE_DELETED',
      actor_name: actor,
      at,
      error: `Báo giá ${row.quote_number} đã bị xóa bởi ${actor}${at ? ` lúc ${at}` : ''}. Không thể In / Xuất PDF / Excel / Word.`
    };
  }
  if (row.status === 'cancelled') {
    const actor = row.cancelled_by_name || row.cancelled_by || 'Quản trị viên';
    const at = row.cancelled_at || row.updated_at || '';
    const reason = row.cancelled_reason || '';
    return {
      status: 403,
      code: 'QUOTE_CANCELLED',
      actor_name: actor,
      at,
      reason,
      error: `Báo giá ${row.quote_number} đã bị hủy bởi ${actor}${at ? ` lúc ${at}` : ''}${reason ? ` (Lý do: ${reason})` : ''}. Không thể In / Xuất PDF / Excel / Word.`
    };
  }
  if (row.status === 'superseded') {
    return {
      status: 403,
      code: 'QUOTE_SUPERSEDED',
      error: `Báo giá ${row.quote_number} đã bị thay thế bởi phiên bản mới hơn (chỉ đọc). Vui lòng mở phiên bản mới nhất để xuất file.`
    };
  }
  if (!isBasicFlow(row)) {
    // Báo giá chính thức PHẢI được Giám đốc duyệt trước khi xuất (Mã 22)
    if (row.status !== 'approved' && row.status !== 'sent') {
      return {
        status: 403,
        code: 'APPROVAL_REQUIRED',
        error: 'Cần Giám đốc duyệt trước khi xuất'
      };
    }
  }
  // Mã 26(3): Bắt buộc chọn Địa điểm giao hàng trước khi xuất PDF / Excel / Word / In
  let parsedTerms = {};
  try { parsedTerms = JSON.parse(row.terms_json || '{}'); } catch {}
  const dp = normalizeDeliveryPlaceTerms(parsedTerms);
  if (!dp.validForExport) {
    return {
      status: 400,
      code: 'DELIVERY_PLACE_REQUIRED',
      error: dp.exportError
    };
  }
  return null;
}

function notifyQuoteStakeholders(quoteRow, actorUser, payload) {
  const recipients = new Set();
  const curPic = resolveQuotePicInfo(quoteRow);
  if (curPic.username && curPic.username !== actorUser.username) {
    recipients.add(curPic.username);
  }
  if (quoteRow.created_by && quoteRow.created_by !== actorUser.username) {
    recipients.add(quoteRow.created_by);
  }
  if (quoteRow.previous_pic_username && quoteRow.previous_pic_username !== actorUser.username) {
    recipients.add(quoteRow.previous_pic_username);
  }
  const picNames = [quoteRow.pic_name, quoteRow.previous_pic_name]
    .map(x => String(x || '').trim().toLowerCase())
    .filter(Boolean);
  if (picNames.length > 0) {
    const activeUsers = db.prepare('SELECT username, full_name FROM users WHERE is_active = 1').all();
    for (const u of activeUsers) {
      if (u.username === actorUser.username) continue;
      const fn = String(u.full_name || '').trim().toLowerCase();
      if (!fn) continue;
      if (picNames.some(picRaw => picRaw.includes(fn) || fn.includes(picRaw))) {
        recipients.add(u.username);
      }
    }
  }
  if (recipients.size > 0) {
    notifyUsersList(Array.from(recipients), payload);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method;

    // =========================================================================
    // PUBLIC AUTH ROUTES (No token required)
    // =========================================================================
    if (pathname === '/api/auth/login' && method === 'POST') {
      const clientIp = getClientIp(req);
      const rl = checkLoginRateLimit(clientIp);
      if (rl.blocked) {
        return sendJson(res, 429, {
          error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${rl.remainMin} phút.`
        });
      }

      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      if (!username || !password) {
        return sendJson(res, 400, { error: 'Vui lòng nhập đầy đủ Tên đăng nhập và Mật khẩu.' });
      }

      const userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
      if (!userRow) {
        recordLoginFailure(clientIp);
        return sendJson(res, 401, { error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
      }

      if (!Number(userRow.is_active)) {
        return sendJson(res, 403, { error: 'Tài khoản này đã bị khóa. Vui lòng liên hệ Quản trị viên.' });
      }

      if (!verifyPassword(password, userRow.password_hash)) {
        recordLoginFailure(clientIp);
        return sendJson(res, 401, { error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
      }

      clearLoginFailure(clientIp);

      const token = crypto.randomBytes(32).toString('hex');
      db.prepare(`
        INSERT INTO sessions (token, user_id, username, created_at, expires_at)
        VALUES (?, ?, ?, datetime('now', '+7 hours'), datetime('now', '+7 hours', '+7 days'))
      `).run(token, userRow.id, userRow.username);

      db.prepare(`
        UPDATE users SET last_login = datetime('now', '+7 hours') WHERE id = ?
      `).run(userRow.id);

      const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userRow.id);
      const cleanUser = sanitizeUser(updatedUser);
      logAudit(cleanUser.username, cleanUser.full_name, 'LOGIN', `Đăng nhập hệ thống (Vai trò: ${cleanUser.role})`);

      return sendJson(res, 200, {
        token,
        user: cleanUser,
        permissions: cleanUser.permissions
      });
    }

    // =========================================================================
    // PROTECTED API ROUTES (Require Authentication)
    // =========================================================================
    if (pathname.startsWith('/api/')) {
      const auth = getAuthenticatedUser(req, parsedUrl);
      if (!auth) {
        return sendJson(res, 401, { error: 'Phiên đăng nhập đã hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại.' });
      }

      const currentUser = auth.user;
      const perms = auth.permissions;
      const showCost = Boolean(perms.canViewCost);

      if (pathname === '/api/auth/me' && method === 'GET') {
        return sendJson(res, 200, {
          user: sanitizeUser(currentUser),
          permissions: perms
        });
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        if (auth.token) {
          db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.token);
        }
        logAudit(currentUser.username, currentUser.full_name, 'LOGOUT', 'Đăng xuất khỏi hệ thống');
        return sendJson(res, 200, { success: true });
      }

      if (pathname === '/api/auth/change-password' && method === 'POST') {
        const body = await readJsonBody(req);
        const currentPass = String(body.currentPassword || '');
        const newPass = String(body.newPassword || '');
        if (!newPass || newPass.length < 4) {
          return sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 4 ký tự.' });
        }
        if (!verifyPassword(currentPass, currentUser.password_hash)) {
          return sendJson(res, 400, { error: 'Mật khẩu hiện tại không đúng.' });
        }
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPass), currentUser.id);
        logAudit(currentUser.username, currentUser.full_name, 'CHANGE_PASSWORD', 'Tự đổi mật khẩu cá nhân');
        return sendJson(res, 200, { success: true });
      }

      // --- BOOTSTRAP DATA ---
      if (pathname === '/api/bootstrap' && method === 'GET') {
        const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all().map(u => sanitizeUser(u));
        const rawModels = db.prepare('SELECT * FROM tower_models ORDER BY id ASC').all();
        const rawEquip = db.prepare('SELECT * FROM equipment_catalog ORDER BY id ASC').all();

        let rawQuotes = db.prepare('SELECT * FROM quotations WHERE COALESCE(is_deleted, 0) = 0 ORDER BY updated_at DESC, id DESC').all();
        let rawDeletedQuotes = db.prepare('SELECT * FROM quotations WHERE COALESCE(is_deleted, 0) = 1 ORDER BY deleted_at DESC, id DESC').all();
        if (!perms.canViewAllQuotes) {
          rawQuotes = rawQuotes.filter(q => canUserAccessQuote(q, currentUser, perms));
          rawDeletedQuotes = rawDeletedQuotes.filter(q => canUserAccessQuote(q, currentUser, perms));
        }

        const notifications = db.prepare(`
          SELECT * FROM notifications WHERE recipient_username = ?
          ORDER BY id DESC LIMIT 40
        `).all(currentUser.username);
        const unreadNotifs = db.prepare(`
          SELECT COUNT(*) as cnt FROM notifications WHERE recipient_username = ? AND is_read = 0
        `).get(currentUser.username)?.cnt || 0;

        return sendJson(res, 200, {
          currentUser: sanitizeUser(currentUser),
          permissions: perms,
          users,
          tower_models: rawModels.map(m => formatModelRow(m, showCost)),
          equipment_catalog: rawEquip.map(e => formatEquipRow(e, showCost)),
          quotations: rawQuotes.map(q => formatQuoteRow(q, showCost)),
          deleted_quotations: rawDeletedQuotes.map(q => formatQuoteRow(q, showCost)),
          notifications,
          unread_notifications: unreadNotifs
        });
      }

      // --- REALTIME LIGHTWEIGHT SYNC (Mã 19 + Mã 21: tự động đồng bộ danh sách, thùng rác & báo giá đang mở) ---
      if (pathname === '/api/sync' && method === 'GET') {
        let rawQuotes = db.prepare('SELECT * FROM quotations WHERE COALESCE(is_deleted, 0) = 0 ORDER BY updated_at DESC, id DESC').all();
        let rawDeletedQuotes = db.prepare('SELECT * FROM quotations WHERE COALESCE(is_deleted, 0) = 1 ORDER BY deleted_at DESC, id DESC').all();
        if (!perms.canViewAllQuotes) {
          rawQuotes = rawQuotes.filter(q => canUserAccessQuote(q, currentUser, perms));
          rawDeletedQuotes = rawDeletedQuotes.filter(q => canUserAccessQuote(q, currentUser, perms));
        }
        const activeIdParam = Number(parsedUrl.searchParams.get('active_id') || 0);
        let activeQuoteMeta = null;
        if (activeIdParam > 0) {
          const activeRow = db.prepare('SELECT * FROM quotations WHERE id = ?').get(activeIdParam);
          if (activeRow && canUserAccessQuote(activeRow, currentUser, perms)) {
            activeQuoteMeta = formatQuoteRow(activeRow, showCost);
          } else {
            activeQuoteMeta = { id: activeIdParam, missing: true };
          }
        }
        const notifications = db.prepare(`
          SELECT * FROM notifications WHERE recipient_username = ?
          ORDER BY id DESC LIMIT 40
        `).all(currentUser.username);
        const unreadNotifs = db.prepare(`
          SELECT COUNT(*) as cnt FROM notifications WHERE recipient_username = ? AND is_read = 0
        `).get(currentUser.username)?.cnt || 0;

        return sendJson(res, 200, {
          quotations: rawQuotes.map(q => formatQuoteRow(q, showCost)),
          deleted_quotations: rawDeletedQuotes.map(q => formatQuoteRow(q, showCost)),
          active_quote_meta: activeQuoteMeta,
          notifications,
          unread_notifications: unreadNotifs,
          server_time: nowVN()
        });
      }

      // =======================================================================
      // NOTIFICATIONS APIs
      // =======================================================================
      if (pathname === '/api/notifications' && method === 'GET') {
        const notifications = db.prepare(`
          SELECT * FROM notifications WHERE recipient_username = ?
          ORDER BY id DESC LIMIT 40
        `).all(currentUser.username);
        const unreadCount = db.prepare(`
          SELECT COUNT(*) as cnt FROM notifications WHERE recipient_username = ? AND is_read = 0
        `).get(currentUser.username)?.cnt || 0;
        return sendJson(res, 200, { notifications, unread_count: unreadCount });
      }

      if (pathname === '/api/notifications/read-all' && method === 'POST') {
        db.prepare('UPDATE notifications SET is_read = 1 WHERE recipient_username = ? AND is_read = 0')
          .run(currentUser.username);
        return sendJson(res, 200, { success: true });
      }

      if (pathname === '/api/notifications/clear-read' && method === 'DELETE') {
        db.prepare('DELETE FROM notifications WHERE recipient_username = ? AND is_read = 1')
          .run(currentUser.username);
        return sendJson(res, 200, { success: true });
      }

      const notifReadMatch = pathname.match(/^\/api\/notifications\/(\d+)\/read$/);
      if (notifReadMatch && method === 'POST') {
        db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_username = ?')
          .run(Number(notifReadMatch[1]), currentUser.username);
        return sendJson(res, 200, { success: true });
      }

      // =======================================================================
      // USER ACCOUNT & PERMISSION MANAGEMENT APIs
      // =======================================================================
      if (pathname === '/api/users' && method === 'GET') {
        const allUsers = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
        const quoteCounts = db.prepare('SELECT created_by, COUNT(*) as cnt FROM quotations WHERE COALESCE(is_deleted, 0) = 0 GROUP BY created_by').all();
        const countMap = {};
        quoteCounts.forEach(r => { countMap[r.created_by] = r.cnt; });

        const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40').all();

        return sendJson(res, 200, {
          users: allUsers.map(u => ({
            ...sanitizeUser(u),
            quotes_count: countMap[u.username] || 0
          })),
          audit_logs: logs,
          role_presets: {
            admin: getDefaultPermissionsForRole('admin'),
            manager: getDefaultPermissionsForRole('manager'),
            sale: getDefaultPermissionsForRole('sale'),
            sale_own: getDefaultPermissionsForRole('sale_own')
          }
        });
      }

      if (pathname === '/api/users' && method === 'POST') {
        if (!perms.canManageUsers) {
          return sendJson(res, 403, { error: 'Bạn không có quyền quản lý tài khoản người dùng.' });
        }
        const b = await readJsonBody(req);
        const username = String(b.username || '').trim().toLowerCase();
        const password = String(b.password || '123456');
        const fullName = String(b.full_name || '').trim();
        const role = b.role || 'sale';

        if (!username || !fullName) {
          return sendJson(res, 400, { error: 'Vui lòng nhập Tên đăng nhập và Họ tên.' });
        }

        const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
        if (exists) {
          return sendJson(res, 400, { error: `Tên đăng nhập "${username}" đã tồn tại.` });
        }

        const userPerms = b.permissions || getDefaultPermissionsForRole(role);
        const info = db.prepare(`
          INSERT INTO users (username, password_hash, full_name, email, phone, role, title_vi, title_jp, permissions_json, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          username,
          hashPassword(password),
          fullName,
          b.email || `${username}@kyowakako.vn`,
          b.phone || '',
          role,
          b.title_vi || (role === 'admin' ? 'Ban Giám Đốc / Admin' : role === 'manager' ? 'Quản lý Kinh doanh' : 'Nhân viên Kinh doanh'),
          b.title_jp || (role === 'admin' || role === 'manager' ? '承認者' : '担当者'),
          JSON.stringify(userPerms),
          b.is_active !== undefined ? (b.is_active ? 1 : 0) : 1
        );

        const created = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
        logAudit(currentUser.username, currentUser.full_name, 'CREATE_USER', `Tạo tài khoản mới: ${username} (${fullName} - Vai trò: ${role})`);
        return sendJson(res, 201, sanitizeUser(created));
      }

      const userIdMatch = pathname.match(/^\/api\/users\/(\d+)$/);
      if (userIdMatch && method === 'PUT') {
        if (!perms.canManageUsers) {
          return sendJson(res, 403, { error: 'Bạn không có quyền chỉnh sửa tài khoản và phân quyền.' });
        }
        const targetId = Number(userIdMatch[1]);
        const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy tài khoản.' });

        const b = await readJsonBody(req);
        const nextRole = b.role || existing.role;
        const nextPerms = b.permissions || parseUserPermissions(existing);
        const nextActive = b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active;

        // Prevent locking or revoking own admin user management permission accidentally
        if (targetId === currentUser.id && !nextActive) {
          return sendJson(res, 400, { error: 'Không thể tự khóa tài khoản đang đăng nhập của chính bạn.' });
        }
        if (targetId === currentUser.id && !nextPerms.canManageUsers) {
          return sendJson(res, 400, { error: 'Không thể tự gỡ quyền Quản lý tài khoản của chính bạn.' });
        }

        db.prepare(`
          UPDATE users SET
            full_name = ?,
            email = ?,
            phone = ?,
            role = ?,
            title_vi = ?,
            title_jp = ?,
            permissions_json = ?,
            is_active = ?
          WHERE id = ?
        `).run(
          b.full_name ?? existing.full_name,
          b.email ?? existing.email,
          b.phone ?? existing.phone,
          nextRole,
          b.title_vi ?? existing.title_vi,
          b.title_jp ?? existing.title_jp,
          JSON.stringify(nextPerms),
          nextActive,
          targetId
        );

        if (b.newPassword && String(b.newPassword).trim().length >= 4) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(b.newPassword).trim()), targetId);
        }

        if (!nextActive) {
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
        }

        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        logAudit(currentUser.username, currentUser.full_name, 'UPDATE_USER', `Cập nhật tài khoản & phân quyền: ${updated.username} (Vai trò: ${updated.role}, Active: ${updated.is_active})`);
        return sendJson(res, 200, sanitizeUser(updated));
      }

      if (userIdMatch && method === 'DELETE') {
        if (!perms.canManageUsers) {
          return sendJson(res, 403, { error: 'Bạn không có quyền xóa tài khoản.' });
        }
        const targetId = Number(userIdMatch[1]);
        if (targetId === currentUser.id) {
          return sendJson(res, 400, { error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
        }
        const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
        if (!target) return sendJson(res, 404, { error: 'Không tìm thấy tài khoản.' });

        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
        logAudit(currentUser.username, currentUser.full_name, 'DELETE_USER', `Xóa tài khoản: ${target.username} (${target.full_name})`);
        return sendJson(res, 200, { success: true });
      }

      // =======================================================================
      // QUOTATIONS CRUD
      // =======================================================================
      if (pathname === '/api/quotations' && method === 'GET') {
        const includeDeleted = parsedUrl.searchParams.get('include_deleted') === '1';
        const onlyDeleted = parsedUrl.searchParams.get('only_deleted') === '1';
        let sql = 'SELECT * FROM quotations WHERE COALESCE(is_deleted, 0) = 0 ORDER BY updated_at DESC, id DESC';
        if (onlyDeleted) {
          sql = 'SELECT * FROM quotations WHERE COALESCE(is_deleted, 0) = 1 ORDER BY deleted_at DESC, id DESC';
        } else if (includeDeleted) {
          sql = 'SELECT * FROM quotations ORDER BY updated_at DESC, id DESC';
        }
        let rows = db.prepare(sql).all();
        if (!perms.canViewAllQuotes) {
          rows = rows.filter(q => canUserAccessQuote(q, currentUser, perms));
        }
        return sendJson(res, 200, rows.map(q => formatQuoteRow(q, showCost)));
      }

      const quoteCheckMatch = pathname.match(/^\/api\/quotations\/(\d+)\/check$/);
      if (quoteCheckMatch && method === 'GET') {
        const id = Number(quoteCheckMatch[1]);
        const row = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!row) return sendJson(res, 404, { code: 'NOT_FOUND', error: 'Không tìm thấy báo giá.' });
        if (!canUserAccessQuote(row, currentUser, perms)) {
          return sendJson(res, 403, { error: 'Bạn không có quyền truy cập báo giá này.' });
        }
        const writeBlock = getQuoteWriteBlock(row);
        if (writeBlock) {
          return sendJson(res, writeBlock.status, {
            ...writeBlock,
            quote: formatQuoteRow(row, showCost)
          });
        }
        if (!isCurrentUserPic(row, currentUser)) {
          const picBlock = buildNotPicBlock(row, 'chỉnh sửa nội dung');
          return sendJson(res, picBlock.status, {
            ...picBlock,
            quote: formatQuoteRow(row, showCost)
          });
        }
        return sendJson(res, 200, {
          ok: true,
          id: row.id,
          status: row.status,
          is_deleted: 0,
          pic_username: resolveQuotePicInfo(row).username,
          edit_version: Number(row.edit_version || 1)
        });
      }

      const quoteMatch = pathname.match(/^\/api\/quotations\/(\d+)$/);
      if (quoteMatch && method === 'GET') {
        const id = Number(quoteMatch[1]);
        const row = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!row) return sendJson(res, 404, { error: 'Không tìm thấy báo giá' });
        if (!canUserAccessQuote(row, currentUser, perms)) {
          return sendJson(res, 403, { error: 'Bạn chỉ được phân quyền xem các báo giá do chính mình phụ trách.' });
        }
        const revisions = db.prepare('SELECT id, quote_number, revision, quote_date, status, is_deleted, total_after_tax, updated_at FROM quotations WHERE base_code = ? AND (COALESCE(is_deleted, 0) = 0 OR id = ?) ORDER BY revision ASC').all(row.base_code, row.id);
        const auditHistoryRaw = db.prepare(`
          SELECT id, username, full_name, action, details, reason, changes_json, created_at
          FROM audit_logs
          WHERE details LIKE ?
          ORDER BY id DESC LIMIT 100
        `).all(`%${row.quote_number}%`);
        const auditHistory = auditHistoryRaw.map(h => {
          let changes = [];
          try { changes = h.changes_json ? JSON.parse(h.changes_json) : []; } catch {}
          return {
            id: h.id,
            username: h.username,
            full_name: h.full_name,
            action: h.action,
            details: h.details,
            reason: h.reason || '',
            changes: Array.isArray(changes) ? changes : [],
            created_at: h.created_at
          };
        });
        return sendJson(res, 200, {
          ...formatQuoteRow(row, showCost),
          revisions,
          audit_history: auditHistory
        });
      }

      if (pathname === '/api/quotations' && method === 'POST') {
        const body = await readJsonBody(req);
        const requestedStatus = body.status || 'draft';
        const basicFlow = isBasicFlow(body);

        // Mã 22 & 23: Báo giá căn bản không đi qua quy trình phê duyệt
        if (basicFlow && (requestedStatus === 'pending_approval' || requestedStatus === 'approved')) {
          return sendJson(res, 400, { error: 'Báo giá căn bản không cần quy trình phê duyệt. Vui lòng lưu ở trạng thái Đang soạn hoặc bấm "Gửi báo giá".' });
        }

        // Mã 20: Phân quyền chuẩn giữa Sales (gửi duyệt) và Quản lý/Giám đốc (tự duyệt)
        if (requestedStatus === 'approved' && !perms.canApproveQuote) {
          return sendJson(res, 403, { error: 'Tài khoản Sales không có quyền phê duyệt báo giá. Vui lòng gửi duyệt cho Giám đốc.' });
        }
        if (requestedStatus === 'pending_approval' && perms.canApproveQuote) {
          return sendJson(res, 400, { error: 'Vai trò Quản lý / Giám đốc có quyền tự phê duyệt trực tiếp báo giá chính thức, không cần gửi yêu cầu phê duyệt.' });
        }

        // Mã 26: Bắt buộc chọn Địa điểm giao hàng (và điền nội dung nếu chọn "Khác") trước khi lưu / gửi duyệt
        const dpCreate = normalizeDeliveryPlaceTerms({
          ...(body.terms || {}),
          mgmt_fee_percent: Number(body.mgmt_fee_percent ?? body.terms?.mgmt_fee_percent ?? 5)
        });
        if (!dpCreate.validForSave) {
          return sendJson(res, 400, {
            code: dpCreate.saveCode || 'DELIVERY_PLACE_REQUIRED',
            error: dpCreate.saveError
          });
        }

        // Xác định PIC khởi tạo khi tạo báo giá mới
        let initialPicUser = currentUser.username;
        let initialPicName = body.pic_name || currentUser.full_name;
        let initialPicPhone = body.pic_phone || currentUser.phone || '';
        if (perms.canApproveQuote || currentUser.role === 'admin') {
          const reqPicUser = String(body.pic_username || '').trim().toLowerCase();
          if (reqPicUser) {
            const matchedU = db.prepare('SELECT username, full_name, phone FROM users WHERE LOWER(username) = ? AND is_active = 1').get(reqPicUser);
            if (matchedU) {
              initialPicUser = matchedU.username;
              initialPicName = matchedU.full_name;
              initialPicPhone = matchedU.phone || initialPicPhone;
            }
          }
        }
        const isCreatorAlsoPic = initialPicUser.toLowerCase() === currentUser.username.toLowerCase();
        if ((requestedStatus === 'approved' || requestedStatus === 'pending_approval') && !isCreatorAlsoPic) {
          return sendJson(res, 403, {
            code: 'NOT_QUOTE_PIC',
            error: `Bạn đã chỉ định PIC là ${initialPicName} (@${initialPicUser}). Chỉ PIC hiện tại mới có quyền gửi duyệt hoặc tự phê duyệt báo giá này.`
          });
        }

        const isSelfApprovedOnCreate = requestedStatus === 'approved' && perms.canApproveQuote && isCreatorAlsoPic;
        const rev = Number(body.revision || 1);
        const baseCode = (body.base_code || body.quote_number || `2601-${String(Date.now()).slice(-3)}`).replace(/-\d{2}$/, '');
        const quoteNumber = body.quote_number || `${baseCode}-${String(rev).padStart(2, '0')}`;

        const stmt = db.prepare(`
          INSERT INTO quotations (
            quote_number, base_code, revision, parent_quote_id, quote_date,
            doc_title, flow_type, layout_template, mgmt_fee_mode, status,
            customer_name, customer_address, customer_phone, customer_contact,
            project_name, install_location, lead_time_days, lead_time_note,
            kkvn_address, stamp_type, approver_name, approver_phone,
            pic_username, pic_name, pic_phone, signer_name,
            selected_product_line, selected_model_code,
            subtotal_cost, subtotal_base, subtotal_before_tax,
            vat_percent, vat_amount, total_after_tax,
            sections_json, terms_json, internal_notes, created_by,
            approved_by, approved_at, approval_type,
            edit_version, updated_by, updated_by_name,
            created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?,
            1, ?, ?,
            datetime('now', '+7 hours'), datetime('now', '+7 hours')
          )
        `);

        const info = stmt.run(
          quoteNumber,
          baseCode,
          rev,
          body.parent_quote_id || null,
          body.quote_date || todayVN(),
          body.doc_title || '御見積 BÁO GIÁ',
          basicFlow ? 'basic' : (body.flow_type || 'detailed'),
          body.layout_template || 'tower_bundle',
          body.mgmt_fee_mode || 'separate_to_b',
          requestedStatus,
          body.customer_name || 'KHÁCH HÀNG MỚI',
          body.customer_address || '',
          body.customer_phone || '',
          body.customer_contact || '',
          body.project_name || '',
          body.install_location || '',
          Number(body.lead_time_days ?? 180),
          body.lead_time_note || 'Ngày (kể từ ngày nhận cọc)',
          body.kkvn_address || 'KCN Hòa Bình, Xã Thủ Thừa. Tỉnh Tây Ninh',
          body.stamp_type || 'longan',
          body.approver_name || 'Mr Nguyễn Bảo Trường',
          body.approver_phone || '0898-687-331',
          initialPicUser,
          initialPicName,
          initialPicPhone,
          body.signer_name || (basicFlow ? initialPicName : 'NGUYỄN BẢO TRƯỜNG'),
          body.selected_product_line || '',
          body.selected_model_code || '',
          Number(body.subtotal_cost || 0),
          Number(body.subtotal_base || 0),
          Number(body.subtotal_before_tax || 0),
          Number(body.vat_percent ?? 8),
          Number(body.vat_amount || 0),
          Number(body.total_after_tax || 0),
          JSON.stringify(body.sections || []),
          JSON.stringify(dpCreate.terms),
          body.internal_notes || '',
          currentUser.username,
          isSelfApprovedOnCreate ? currentUser.full_name : null,
          isSelfApprovedOnCreate ? nowVN() : null,
          isSelfApprovedOnCreate ? 'self_approved' : '',
          currentUser.username,
          currentUser.full_name
        );

        const created = db.prepare('SELECT * FROM quotations WHERE id = ?').get(info.lastInsertRowid);
        logAudit(currentUser.username, currentUser.full_name, 'CREATE_QUOTE', `Tạo ${basicFlow ? 'Báo giá căn bản' : 'Báo giá chính thức'} ${created.quote_number} - KH: ${created.customer_name}`);
        if (dpCreate.type === 'other' && dpCreate.vi) {
          logAudit(currentUser.username, currentUser.full_name, 'DELIVERY_PLACE_CUSTOM', `Địa điểm giao hàng nhập tay (Khác) trên báo giá ${created.quote_number}: "${dpCreate.vi}"`);
        }
        if (isSelfApprovedOnCreate) {
          logAudit(currentUser.username, currentUser.full_name, 'SELF_APPROVE_QUOTE', `Giám đốc tự duyệt báo giá ${created.quote_number} (Người duyệt: ${currentUser.full_name})`);
        } else if (created.status === 'pending_approval') {
          logAudit(currentUser.username, currentUser.full_name, 'SUBMIT_APPROVAL', `Gửi duyệt báo giá ${created.quote_number} lên Giám đốc`);
          const fmtAmt = Math.round(Number(created.total_after_tax || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          notifyApprovers(currentUser.username, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'pending_approval',
            title: `Yêu cầu duyệt báo giá ${created.quote_number}`,
            message: `${currentUser.full_name} tạo và gửi duyệt báo giá cho KH ${created.customer_name} (${fmtAmt} đ).`,
            quote_id: created.id,
            quote_number: created.quote_number,
            target_tab: 'flow2'
          });
        }
        return sendJson(res, 201, formatQuoteRow(created, showCost));
      }

      if (quoteMatch && method === 'PUT') {
        const id = Number(quoteMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá' });

        // Mã 21 & Mã 17: Chặn sửa báo giá đã xóa mềm, đã hủy, đã thay thế, đã duyệt / đã gửi (kể cả Admin)
        const writeBlock = getQuoteWriteBlock(existing);
        if (writeBlock) {
          return sendJson(res, writeBlock.status, {
            ...writeBlock,
            quote: formatQuoteRow(existing, showCost)
          });
        }

        // Quyền thao tác STRICT theo PIC: Chỉ PIC hiện tại mới có quyền sửa, lưu, gửi duyệt (người tạo gốc không còn là PIC cũng bị khóa, kể cả Sales hay Giám đốc)
        const isPic = isCurrentUserPic(existing, currentUser);
        if (!isPic) {
          const picBlock = buildNotPicBlock(existing, 'sửa, lưu hoặc gửi duyệt');
          return sendJson(res, picBlock.status, {
            ...picBlock,
            quote: formatQuoteRow(existing, showCost)
          });
        }
        const isCreator = existing.created_by === currentUser.username;
        const isDirectorEmergencyEdit = Boolean(
          !isBasicFlow(existing) &&
          existing.status === 'rejected' &&
          perms.canApproveQuote &&
          isPic &&
          (Number(existing.director_edit_mode || 0) === 1 || !isCreator)
        );

        const body = await readJsonBody(req);
        const nextStatus = body.status || existing.status;
        const nextFlowType = body.flow_type || existing.flow_type || 'detailed';
        const basicFlow = isBasicFlow({ flow_type: nextFlowType });

        if (basicFlow && (nextStatus === 'pending_approval' || nextStatus === 'approved')) {
          return sendJson(res, 400, { error: 'Báo giá căn bản không cần phê duyệt. Vui lòng dùng nút "Gửi báo giá".' });
        }

        // Mã 26: Bắt buộc chọn Địa điểm giao hàng (và điền nội dung nếu chọn "Khác") trước khi lưu / gửi duyệt
        let existingTermsObj = {};
        try { existingTermsObj = JSON.parse(existing.terms_json || '{}'); } catch {}
        const mergedNextTermsRaw = {
          ...(body.terms || existingTermsObj),
          mgmt_fee_percent: Number(body.mgmt_fee_percent ?? body.terms?.mgmt_fee_percent ?? existingTermsObj.mgmt_fee_percent ?? 5)
        };
        const dpUpdate = normalizeDeliveryPlaceTerms(mergedNextTermsRaw);
        if (!dpUpdate.validForSave) {
          return sendJson(res, 400, {
            code: dpUpdate.saveCode || 'DELIVERY_PLACE_REQUIRED',
            error: dpUpdate.saveError
          });
        }

        // Mã 25(4): Khi Giám đốc sửa trực tiếp báo giá Cần chỉnh sửa của Sales, BẮT BUỘC phải nhập lý do chỉnh sửa
        const editReason = String(body.edit_reason || '').trim();
        if (isDirectorEmergencyEdit && !editReason) {
          return sendJson(res, 400, {
            code: 'EDIT_REASON_REQUIRED',
            error: 'Khi Giám đốc sửa trực tiếp báo giá Cần chỉnh sửa, bắt buộc nhập lý do chỉnh sửa trước khi lưu.'
          });
        }

        // Mã 20, Mục 24 (4/12), Mã 25 & Quyền theo PIC: Kiểm tra quyền chuyển trạng thái khi lưu
        if (nextStatus === 'approved') {
          if (!perms.canApproveQuote) {
            return sendJson(res, 403, { error: 'Tài khoản của bạn không có quyền phê duyệt báo giá.' });
          }
          if (!isPic) {
            const picBlock = buildNotPicBlock(existing, 'tự phê duyệt');
            return sendJson(res, picBlock.status, { ...picBlock, quote: formatQuoteRow(existing, showCost) });
          }
        }
        if (nextStatus === 'pending_approval' && perms.canApproveQuote) {
          return sendJson(res, 400, { error: 'Vai trò Quản lý / Giám đốc có quyền tự phê duyệt trực tiếp báo giá chính thức khi đang là PIC, không cần gửi yêu cầu phê duyệt.' });
        }

        // Mã 18: Optimistic Concurrency Control — kiểm tra version trước khi ghi đè
        const serverVersion = Number(existing.edit_version || 1);
        const clientVersion = body.edit_version;
        const hasVersionMismatch = (clientVersion !== undefined && clientVersion !== null && Number(clientVersion) !== serverVersion);
        const hasUpdatedAtMismatch = (clientVersion === undefined && body.expected_updated_at && existing.updated_at && String(body.expected_updated_at) !== String(existing.updated_at));
        if (hasVersionMismatch || hasUpdatedAtMismatch) {
          const lastEditor = existing.updated_by_name || existing.updated_by || existing.pic_name || 'người dùng khác';
          return sendJson(res, 409, {
            code: 'VERSION_CONFLICT',
            error: `Báo giá đã được cập nhật bởi ${lastEditor}, vui lòng tải lại`,
            updated_by: existing.updated_by || '',
            updated_by_name: lastEditor,
            updated_at: existing.updated_at || '',
            current_version: serverVersion
          });
        }

        const subtotalCost = (body.subtotal_cost !== null && body.subtotal_cost !== undefined && showCost)
          ? Number(body.subtotal_cost)
          : existing.subtotal_cost;

        const nextSectionsObj = body.sections || JSON.parse(existing.sections_json || '[]');
        // Ghi lại TẤT CẢ thay đổi trước/sau cho mọi lần lưu báo giá (cả Giám đốc lẫn Sales/Admin)
        const diffResult = buildQuotationStructuredDiff(existing, {
          quote_number: body.quote_number || existing.quote_number,
          quote_date: body.quote_date || existing.quote_date,
          flow_type: nextFlowType,
          doc_title: body.doc_title || existing.doc_title,
          lead_time_days: Number(body.lead_time_days ?? existing.lead_time_days),
          lead_time_note: body.lead_time_note ?? existing.lead_time_note,
          kkvn_address: body.kkvn_address ?? existing.kkvn_address,
          stamp_type: body.stamp_type ?? existing.stamp_type,
          approver_name: body.approver_name ?? existing.approver_name,
          approver_phone: body.approver_phone ?? existing.approver_phone,
          pic_name: existing.pic_name,
          pic_phone: body.pic_phone ?? existing.pic_phone,
          signer_name: body.signer_name ?? existing.signer_name,
          internal_notes: body.internal_notes ?? existing.internal_notes,
          customer_name: body.customer_name ?? existing.customer_name,
          customer_address: body.customer_address ?? existing.customer_address,
          customer_phone: body.customer_phone ?? existing.customer_phone,
          customer_contact: body.customer_contact ?? existing.customer_contact,
          project_name: body.project_name ?? existing.project_name,
          install_location: body.install_location ?? existing.install_location,
          vat_percent: Number(body.vat_percent ?? existing.vat_percent),
          vat_amount: Number(body.vat_amount ?? existing.vat_amount),
          mgmt_fee_mode: body.mgmt_fee_mode || existing.mgmt_fee_mode,
          subtotal_before_tax: Number(body.subtotal_before_tax ?? existing.subtotal_before_tax),
          total_after_tax: Number(body.total_after_tax ?? existing.total_after_tax),
          sections: nextSectionsObj,
          terms: dpUpdate.terms
        });
        const diffEntries = diffResult.entries;
        const diffLines = diffResult.lines;

        const isApprovingNow = nextStatus === 'approved' && existing.status !== 'approved';
        const isDirectorEditedApprove = isApprovingNow && (isDirectorEmergencyEdit || Number(existing.director_edit_mode || 0) === 1);
        const isSelfApproveNow = isApprovingNow && !isDirectorEditedApprove && (existing.created_by === currentUser.username || existing.status !== 'pending_approval');
        const nextApprovedBy = isApprovingNow ? currentUser.full_name : existing.approved_by;
        const nextApprovedAt = isApprovingNow ? nowVN() : existing.approved_at;
        const nextApprovalType = isApprovingNow
          ? (isDirectorEditedApprove ? 'director_edited_approved' : (isSelfApproveNow ? 'self_approved' : 'approved'))
          : (existing.approval_type || '');

        const nextDirectorEditMode = (isDirectorEmergencyEdit || Number(existing.director_edit_mode || 0) === 1) ? 1 : 0;
        const nextDirectorEditedBy = isDirectorEmergencyEdit ? currentUser.username : (existing.director_edited_by || '');
        const nextDirectorEditedByName = isDirectorEmergencyEdit ? currentUser.full_name : (existing.director_edited_by_name || '');
        const nextDirectorEditedAt = isDirectorEmergencyEdit ? nowVN() : (existing.director_edited_at || '');
        const nextPrevPicUser = isDirectorEmergencyEdit ? (existing.previous_pic_username || existing.created_by || '') : (existing.previous_pic_username || '');
        const nextPrevPicName = isDirectorEmergencyEdit ? (existing.previous_pic_name || existing.pic_name || '') : (existing.previous_pic_name || '');

        db.prepare(`
          UPDATE quotations SET
            quote_number = ?,
            base_code = ?,
            revision = ?,
            quote_date = ?,
            doc_title = ?,
            flow_type = ?,
            layout_template = ?,
            mgmt_fee_mode = ?,
            status = ?,
            customer_name = ?,
            customer_address = ?,
            customer_phone = ?,
            customer_contact = ?,
            project_name = ?,
            install_location = ?,
            lead_time_days = ?,
            lead_time_note = ?,
            kkvn_address = ?,
            stamp_type = ?,
            approver_name = ?,
            approver_phone = ?,
            pic_name = ?,
            pic_phone = ?,
            signer_name = ?,
            selected_product_line = ?,
            selected_model_code = ?,
            subtotal_cost = ?,
            subtotal_base = ?,
            subtotal_before_tax = ?,
            vat_percent = ?,
            vat_amount = ?,
            total_after_tax = ?,
            sections_json = ?,
            terms_json = ?,
            internal_notes = ?,
            approved_by = ?,
            approved_at = ?,
            approval_type = ?,
            director_edit_mode = ?,
            director_edited_by = ?,
            director_edited_by_name = ?,
            director_edited_at = ?,
            previous_pic_username = ?,
            previous_pic_name = ?,
            edit_version = COALESCE(edit_version, 1) + 1,
            updated_by = ?,
            updated_by_name = ?,
            updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(
          body.quote_number || existing.quote_number,
          body.base_code || existing.base_code,
          Number(body.revision ?? existing.revision),
          body.quote_date || existing.quote_date,
          body.doc_title || existing.doc_title,
          body.flow_type || existing.flow_type,
          body.layout_template || existing.layout_template,
          body.mgmt_fee_mode || existing.mgmt_fee_mode,
          nextStatus,
          body.customer_name ?? existing.customer_name,
          body.customer_address ?? existing.customer_address,
          body.customer_phone ?? existing.customer_phone,
          body.customer_contact ?? existing.customer_contact,
          body.project_name ?? existing.project_name,
          body.install_location ?? existing.install_location,
          Number(body.lead_time_days ?? existing.lead_time_days),
          body.lead_time_note ?? existing.lead_time_note,
          body.kkvn_address ?? existing.kkvn_address,
          body.stamp_type ?? existing.stamp_type,
          body.approver_name ?? existing.approver_name,
          body.approver_phone ?? existing.approver_phone,
          existing.pic_name,
          body.pic_phone ?? existing.pic_phone,
          body.signer_name ?? existing.signer_name,
          body.selected_product_line ?? existing.selected_product_line,
          body.selected_model_code ?? existing.selected_model_code,
          subtotalCost,
          Number(body.subtotal_base ?? existing.subtotal_base),
          Number(body.subtotal_before_tax ?? existing.subtotal_before_tax),
          Number(body.vat_percent ?? existing.vat_percent),
          Number(body.vat_amount ?? existing.vat_amount),
          Number(body.total_after_tax ?? existing.total_after_tax),
          JSON.stringify(nextSectionsObj),
          JSON.stringify(dpUpdate.terms),
          body.internal_notes ?? existing.internal_notes,
          nextApprovedBy,
          nextApprovedAt,
          nextApprovalType,
          nextDirectorEditMode,
          nextDirectorEditedBy,
          nextDirectorEditedByName,
          nextDirectorEditedAt,
          nextPrevPicUser,
          nextPrevPicName,
          currentUser.username,
          currentUser.full_name,
          id
        );

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        const oldDp = normalizeDeliveryPlaceTerms(existingTermsObj);
        if (dpUpdate.type === 'other' && dpUpdate.vi && (oldDp.type !== 'other' || oldDp.vi !== dpUpdate.vi)) {
          logAudit(
            currentUser.username,
            currentUser.full_name,
            'DELIVERY_PLACE_CUSTOM',
            `Địa điểm giao hàng nhập tay (Khác) trên báo giá ${updated.quote_number}: "${dpUpdate.vi}"${oldDp.vi ? ` (Trước đó: "${oldDp.vi}")` : ''}`
          );
        }

        if (isDirectorEmergencyEdit) {
          const diffSummary = diffLines.length > 0 ? diffLines.join(' ; ') : 'Không thay đổi giá trị trường dữ liệu';
          logAudit(
            currentUser.username,
            currentUser.full_name,
            isApprovingNow ? 'DIRECTOR_EDIT_APPROVE_QUOTE' : 'DIRECTOR_EDIT_QUOTE',
            `[Giám đốc chỉnh sửa và duyệt] ${isApprovingNow ? 'Lưu chỉnh sửa và phê duyệt' : 'Lưu chỉnh sửa trực tiếp'} báo giá ${updated.quote_number} (${diffEntries.length} thay đổi) — Người thực hiện: ${currentUser.full_name}`,
            { reason: editReason, changes: diffEntries }
          );
          const fmtAmt = Math.round(Number(updated.total_after_tax || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          notifyQuoteStakeholders(existing, currentUser, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: isApprovingNow ? 'approved' : 'director_editing',
            title: isApprovingNow
              ? `Giám đốc đã sửa trực tiếp và duyệt báo giá ${updated.quote_number}`
              : `Giám đốc đã sửa trực tiếp báo giá ${updated.quote_number}`,
            message: `${currentUser.full_name} ${isApprovingNow ? 'đã sửa và phê duyệt' : 'vừa lưu chỉnh sửa'} báo giá ${updated.quote_number} (KH: ${updated.customer_name}, ${fmtAmt} đ, ${diffEntries.length} thay đổi). Lý do: ${editReason}`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: isApprovingNow ? 'print' : 'flow2'
          });
        } else {
          logAudit(
            currentUser.username,
            currentUser.full_name,
            'UPDATE_QUOTE',
            `Cập nhật báo giá ${updated.quote_number}${diffEntries.length > 0 ? ` (${diffEntries.length} thay đổi)` : ''}`,
            { reason: editReason, changes: diffEntries }
          );
          if (isApprovingNow) {
            if (isSelfApproveNow) {
              logAudit(currentUser.username, currentUser.full_name, 'SELF_APPROVE_QUOTE', `Giám đốc tự duyệt báo giá ${updated.quote_number} (Người duyệt: ${currentUser.full_name})`);
            } else {
              logAudit(currentUser.username, currentUser.full_name, 'APPROVE_QUOTE', `Phê duyệt báo giá ${updated.quote_number} của @${updated.created_by} (Người duyệt: ${currentUser.full_name})`);
            }
          } else if (nextStatus === 'pending_approval' && existing.status !== 'pending_approval') {
            logAudit(currentUser.username, currentUser.full_name, 'SUBMIT_APPROVAL', `Gửi duyệt báo giá ${updated.quote_number} lên Giám đốc`);
            const fmtAmt = Math.round(Number(updated.total_after_tax || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
            notifyApprovers(currentUser.username, {
              actor_username: currentUser.username,
              actor_name: currentUser.full_name,
              type: 'pending_approval',
              title: `Yêu cầu duyệt báo giá ${updated.quote_number}`,
              message: `${currentUser.full_name} gửi duyệt báo giá cho KH ${updated.customer_name} (${fmtAmt} đ).`,
              quote_id: updated.id,
              quote_number: updated.quote_number,
              target_tab: 'flow2'
            });
          }
        }
        return sendJson(res, 200, formatQuoteRow(updated, showCost));
      }

      // Mã 21: BỎ XÓA CỨNG — CHỈ XÓA MỀM CHO BG CHƯA DUYỆT/CHƯA GỬI (KHÔI PHỤC ĐƯỢC, LƯU LỊCH SỬ)
      if (quoteMatch && method === 'DELETE') {
        if (!perms.canDeleteQuote) {
          return sendJson(res, 403, { error: 'Tài khoản của bạn không được cấp quyền xóa báo giá.' });
        }
        const id = Number(quoteMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });
        if (Number(existing.is_deleted || 0) === 1) {
          return sendJson(res, 400, { error: 'Báo giá này đã nằm trong thùng rác.' });
        }
        if (existing.status === 'approved' || existing.status === 'sent') {
          return sendJson(res, 403, {
            code: 'CANNOT_DELETE_APPROVED_OR_SENT',
            error: `Báo giá ${existing.quote_number} đã duyệt hoặc đã gửi khách hàng nên KHÔNG THỂ XÓA. Vui lòng dùng chức năng HỦY (kèm lý do).`
          });
        }
        if (existing.status === 'cancelled') {
          return sendJson(res, 403, {
            code: 'CANNOT_DELETE_CANCELLED',
            error: `Báo giá ${existing.quote_number} đã hủy phải được giữ lại trong danh sách và lịch sử, không thể xóa.`
          });
        }

        const deletedAt = nowVN();
        db.prepare(`
          UPDATE quotations
          SET is_deleted = 1,
              deleted_by = ?,
              deleted_by_name = ?,
              deleted_at = ?,
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(currentUser.username, currentUser.full_name, deletedAt, currentUser.username, currentUser.full_name, id);

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'SOFT_DELETE_QUOTE',
          `Xóa mềm báo giá ${existing.quote_number} (Trạng thái cũ: ${existing.status}) bởi ${currentUser.full_name} lúc ${deletedAt}`
        );
        notifyQuoteStakeholders(existing, currentUser, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'deleted',
          title: `Báo giá ${existing.quote_number} đã bị xóa`,
          message: `${currentUser.full_name} đã xóa báo giá ${existing.quote_number} (KH: ${existing.customer_name}) lúc ${deletedAt}. Có thể khôi phục trong Thùng rác.`,
          quote_id: existing.id,
          quote_number: existing.quote_number,
          target_tab: 'quotes'
        });
        return sendJson(res, 200, { success: true, soft_deleted: true, quote: formatQuoteRow(updated, showCost) });
      }

      // Mã 21(3)(4): KHÔI PHỤC BÁO GIÁ ĐÃ XÓA MỀM
      const restoreMatch = pathname.match(/^\/api\/quotations\/(\d+)\/restore$/);
      if (restoreMatch && method === 'POST') {
        const id = Number(restoreMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });
        if (!perms.canDeleteQuote && currentUser.role !== 'admin' && !perms.canApproveQuote && existing.deleted_by !== currentUser.username) {
          return sendJson(res, 403, { error: 'Bạn không có quyền khôi phục báo giá này.' });
        }
        if (Number(existing.is_deleted || 0) !== 1) {
          return sendJson(res, 400, { error: 'Báo giá này không ở trạng thái đã xóa.' });
        }

        const restoredAt = nowVN();
        db.prepare(`
          UPDATE quotations
          SET is_deleted = 0,
              deleted_by = '',
              deleted_by_name = '',
              deleted_at = '',
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(currentUser.username, currentUser.full_name, id);

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'RESTORE_QUOTE',
          `Khôi phục báo giá ${existing.quote_number} bởi ${currentUser.full_name} lúc ${restoredAt}`
        );
        notifyQuoteStakeholders(existing, currentUser, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'restored',
          title: `Báo giá ${existing.quote_number} đã được khôi phục`,
          message: `${currentUser.full_name} đã khôi phục báo giá ${existing.quote_number} (KH: ${existing.customer_name}) lúc ${restoredAt}.`,
          quote_id: existing.id,
          quote_number: existing.quote_number,
          target_tab: 'quotes'
        });
        return sendJson(res, 200, { success: true, quote: formatQuoteRow(updated, showCost) });
      }

      // Mã 21(2)(4)(5)(6): HỦY BÁO GIÁ ĐÃ DUYỆT / ĐÃ GỬI KH (BẮT BUỘC LÝ DO, GIỮ BẢN GHI, THÔNG BÁO PIC)
      const cancelMatch = pathname.match(/^\/api\/quotations\/(\d+)\/cancel$/);
      if (cancelMatch && method === 'POST') {
        const id = Number(cancelMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });
        if (Number(existing.is_deleted || 0) === 1) {
          return sendJson(res, 410, { code: 'QUOTE_DELETED', error: `Báo giá ${existing.quote_number} đã bị xóa trước đó.` });
        }
        const canCancel = Boolean(perms.canApproveQuote || perms.canDeleteQuote || currentUser.role === 'admin' || existing.created_by === currentUser.username);
        if (!canCancel) {
          return sendJson(res, 403, { error: 'Bạn không có quyền hủy báo giá này.' });
        }
        if (existing.status !== 'approved' && existing.status !== 'sent') {
          return sendJson(res, 400, {
            error: 'Chỉ báo giá Đã duyệt hoặc Đã gửi khách hàng mới dùng chức năng HỦY. Báo giá đang soạn vui lòng dùng Xóa mềm.'
          });
        }
        const body = await readJsonBody(req);
        const reason = String(body.reason || '').trim();
        if (!reason) {
          return sendJson(res, 400, { error: 'Vui lòng nhập lý do hủy báo giá (bắt buộc).' });
        }

        const cancelledAt = nowVN();
        db.prepare(`
          UPDATE quotations
          SET status = 'cancelled',
              cancelled_by = ?,
              cancelled_by_name = ?,
              cancelled_at = ?,
              cancelled_reason = ?,
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(currentUser.username, currentUser.full_name, cancelledAt, reason, currentUser.username, currentUser.full_name, id);

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'CANCEL_QUOTE',
          `Hủy báo giá ${existing.quote_number} (Trạng thái cũ: ${existing.status}) bởi ${currentUser.full_name} lúc ${cancelledAt}`,
          { reason }
        );

        // Thông báo cho nhân viên phụ trách (created_by + PIC)
        notifyQuoteStakeholders(existing, currentUser, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'cancelled',
          title: `Báo giá ${existing.quote_number} đã bị hủy`,
          message: `${currentUser.full_name} đã hủy báo giá ${existing.quote_number} (KH: ${existing.customer_name}) lúc ${cancelledAt}. Lý do: ${reason}`,
          quote_id: existing.id,
          quote_number: existing.quote_number,
          target_tab: 'quotes'
        });
        // Nếu Sales tự hủy báo giá đã gửi của mình, thông báo thêm cho Giám đốc
        if (!perms.canApproveQuote) {
          notifyApprovers(currentUser.username, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'cancelled',
            title: `Báo giá ${existing.quote_number} đã bị hủy`,
            message: `${currentUser.full_name} đã hủy báo giá ${existing.quote_number} (KH: ${existing.customer_name}) lúc ${cancelledAt}. Lý do: ${reason}`,
            quote_id: existing.id,
            quote_number: existing.quote_number,
            target_tab: 'quotes'
          });
        }
        return sendJson(res, 200, { success: true, quote: formatQuoteRow(updated, showCost) });
      }

      // Mã 21(5) & Mã 22: API KIỂM TRA & GHI NHẬN QUYỀN XUẤT FILE (PDF / EXCEL / WORD / IN)
      const exportMatch = pathname.match(/^\/api\/quotations\/(\d+)\/export$/);
      if (exportMatch && method === 'POST') {
        const id = Number(exportMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });
        if (!canUserAccessQuote(existing, currentUser, perms)) {
          return sendJson(res, 403, { error: 'Bạn không có quyền truy cập báo giá này.' });
        }

        const exportBlock = getQuoteExportBlock(existing);
        if (exportBlock) {
          return sendJson(res, exportBlock.status, {
            ...exportBlock,
            quote: formatQuoteRow(existing, showCost)
          });
        }

        const body = await readJsonBody(req).catch(() => ({}));
        const fmt = String(body.format || 'pdf').toUpperCase();
        const basic = isBasicFlow(existing);
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'EXPORT_QUOTE',
          `Xuất ${fmt} báo giá ${existing.quote_number} (${basic ? 'Báo giá căn bản - mộc nhỏ, chữ ký người lập, không watermark' : 'Báo giá chính thức đã duyệt - mộc chuẩn, chữ ký Giám đốc'})`
        );
        return sendJson(res, 200, {
          allowed: true,
          flow_type: basic ? 'basic' : 'detailed',
          stamp_mode: basic ? 'small' : 'standard',
          signer_mode: basic ? 'creator' : 'director',
          show_watermark: !basic,
          quote: formatQuoteRow(existing, showCost)
        });
      }

      // Mã 23: GỬI BÁO GIÁ CĂN BẢN (XUẤT FILE, GHI NHẬN ĐÃ GỬI, THÔNG BÁO GIÁM ĐỐC, KHÔNG CẦN DUYỆT)
      const sendBasicMatch = pathname.match(/^\/api\/quotations\/(\d+)\/send-basic$/);
      if (sendBasicMatch && method === 'POST') {
        const id = Number(sendBasicMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });
        if (!canUserAccessQuote(existing, currentUser, perms)) {
          return sendJson(res, 403, { error: 'Bạn không có quyền truy cập báo giá này.' });
        }
        if (Number(existing.is_deleted || 0) === 1) {
          const blk = getQuoteWriteBlock(existing);
          return sendJson(res, blk.status, { ...blk, quote: formatQuoteRow(existing, showCost) });
        }
        if (existing.status === 'cancelled' || existing.status === 'superseded') {
          const blk = getQuoteWriteBlock(existing);
          return sendJson(res, blk.status, { ...blk, quote: formatQuoteRow(existing, showCost) });
        }
        if (!isBasicFlow(existing)) {
          return sendJson(res, 400, {
            error: 'Nút "Gửi báo giá" chỉ áp dụng cho Báo giá căn bản. Báo giá chính thức phải được Giám đốc duyệt trước khi đánh dấu Đã gửi KH.'
          });
        }
        if (!isCurrentUserPic(existing, currentUser)) {
          const picBlock = buildNotPicBlock(existing, 'gửi báo giá căn bản');
          return sendJson(res, picBlock.status, { ...picBlock, quote: formatQuoteRow(existing, showCost) });
        }
        // Mã 26(3): Báo giá căn bản cũng bắt buộc chọn Địa điểm giao hàng trước khi xuất/gửi
        let basicTermsObj = {};
        try { basicTermsObj = JSON.parse(existing.terms_json || '{}'); } catch {}
        const dpBasic = normalizeDeliveryPlaceTerms(basicTermsObj);
        if (!dpBasic.validForExport) {
          return sendJson(res, 400, {
            code: 'DELIVERY_PLACE_REQUIRED',
            error: dpBasic.exportError
          });
        }

        const body = await readJsonBody(req).catch(() => ({}));
        const sentAt = nowVN();
        const sentDate = String(body.sent_date || '').trim() || todayVN();
        const sentMethod = String(body.sent_method || '').trim() || 'Xuất PDF gửi KH';

        db.prepare(`
          UPDATE quotations
          SET status = 'sent',
              sent_at = ?,
              sent_date = ?,
              sent_method = ?,
              sent_by = ?,
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(sentAt, sentDate, sentMethod, currentUser.full_name, currentUser.username, currentUser.full_name, id);

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'SEND_BASIC_QUOTE',
          `Gửi Báo giá căn bản ${updated.quote_number} cho KH ${updated.customer_name} (Ngày gửi: ${sentDate}, Hình thức: ${sentMethod}, Người gửi: ${currentUser.full_name})`
        );

        const fmtAmt = Math.round(Number(updated.total_after_tax || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        notifyApprovers(currentUser.username, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'sent',
          title: `Đã gửi Báo giá căn bản ${updated.quote_number}`,
          message: `${currentUser.full_name} đã xuất file và gửi Báo giá căn bản cho KH ${updated.customer_name} (${fmtAmt} đ).`,
          quote_id: updated.id,
          quote_number: updated.quote_number,
          target_tab: 'quotes'
        });
        notifyQuoteStakeholders(updated, currentUser, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'sent',
          title: `Báo giá căn bản ${updated.quote_number} đã được gửi KH`,
          message: `${currentUser.full_name} đã xuất và gửi Báo giá căn bản cho KH ${updated.customer_name} lúc ${sentAt}.`,
          quote_id: updated.id,
          quote_number: updated.quote_number,
          target_tab: 'quotes'
        });

        return sendJson(res, 200, {
          success: true,
          quote: formatQuoteRow(updated, showCost),
          export_meta: {
            flow_type: 'basic',
            stamp_mode: 'small',
            signer_mode: 'creator',
            show_watermark: false
          }
        });
      }

      const revMatch = pathname.match(/^\/api\/quotations\/(\d+)\/revision$/);
      if (revMatch && method === 'POST') {
        const id = Number(revMatch[1]);
        const orig = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!orig) return sendJson(res, 404, { error: 'Không tìm thấy báo giá gốc' });
        if (Number(orig.is_deleted || 0) === 1) {
          return sendJson(res, 410, { code: 'QUOTE_DELETED', error: `Báo giá ${orig.quote_number} đã bị xóa, vui lòng khôi phục trước khi tạo phiên bản mới.` });
        }

        const maxRevRow = db.prepare('SELECT MAX(revision) as max_rev FROM quotations WHERE base_code = ?').get(orig.base_code);
        const nextRev = (maxRevRow?.max_rev || orig.revision || 1) + 1;
        const nextQuoteNumber = `${orig.base_code}-${String(nextRev).padStart(2, '0')}`;
        const today = todayVN();

        const info = db.prepare(`
          INSERT INTO quotations (
            quote_number, base_code, revision, parent_quote_id, quote_date,
            doc_title, flow_type, layout_template, mgmt_fee_mode, status,
            customer_name, customer_address, customer_phone, customer_contact,
            project_name, install_location, lead_time_days, lead_time_note,
            kkvn_address, stamp_type, approver_name, approver_phone,
            pic_username, pic_name, pic_phone, signer_name,
            selected_product_line, selected_model_code,
            subtotal_cost, subtotal_base, subtotal_before_tax,
            vat_percent, vat_amount, total_after_tax,
            sections_json, terms_json, internal_notes, created_by,
            edit_version, updated_by, updated_by_name, approval_type,
            created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, 'draft',
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?,
            ?, ?, ?,
            ?, ?, ?,
            ?, ?, ?, ?,
            1, ?, ?, '',
            datetime('now', '+7 hours'), datetime('now', '+7 hours')
          )
        `).run(
          nextQuoteNumber, orig.base_code, nextRev, orig.id, today,
          orig.doc_title, orig.flow_type, orig.layout_template, orig.mgmt_fee_mode,
          orig.customer_name, orig.customer_address, orig.customer_phone, orig.customer_contact,
          orig.project_name, orig.install_location, orig.lead_time_days, orig.lead_time_note,
          orig.kkvn_address, orig.stamp_type, orig.approver_name, orig.approver_phone,
          currentUser.username, currentUser.full_name, currentUser.phone || orig.pic_phone, orig.signer_name,
          orig.selected_product_line, orig.selected_model_code,
          orig.subtotal_cost, orig.subtotal_base, orig.subtotal_before_tax,
          orig.vat_percent, orig.vat_amount, orig.total_after_tax,
          orig.sections_json, orig.terms_json,
          `Phiên bản mới (${nextQuoteNumber}) tạo từ ${orig.quote_number}. ${orig.internal_notes || ''}`,
          currentUser.username,
          currentUser.username,
          currentUser.full_name
        );

        // NOTE THUẬT NGỮ — Rev: Bản cũ chuyển sang "Đã thay thế" (superseded) và chỉ đọc
        if (orig.status !== 'cancelled' && orig.status !== 'superseded') {
          db.prepare(`
            UPDATE quotations
            SET status = 'superseded',
                edit_version = COALESCE(edit_version, 1) + 1,
                updated_by = ?,
                updated_by_name = ?,
                updated_at = datetime('now', '+7 hours')
            WHERE id = ?
          `).run(currentUser.username, currentUser.full_name, orig.id);
        }

        const created = db.prepare('SELECT * FROM quotations WHERE id = ?').get(info.lastInsertRowid);
        logAudit(currentUser.username, currentUser.full_name, 'NEW_REVISION', `Tạo revision ${created.quote_number} từ ${orig.quote_number} (Bản ${orig.quote_number} chuyển sang Đã thay thế - chỉ đọc)`);
        if (orig.created_by && orig.created_by !== currentUser.username) {
          createNotification({
            recipient_username: orig.created_by,
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'revision',
            title: `Phiên bản mới ${created.quote_number}`,
            message: `${currentUser.full_name} vừa tạo phiên bản mới ${created.quote_number} từ báo giá ${orig.quote_number} (KH: ${orig.customer_name}). Bản cũ chuyển sang "Đã thay thế".`,
            quote_id: created.id,
            quote_number: created.quote_number,
            target_tab: 'flow2'
          });
        }
        return sendJson(res, 201, formatQuoteRow(created, showCost));
      }

      // Mã 24: RÚT BÁO GIÁ TỪ "CHỜ DUYỆT" VỀ "ĐANG SOẠN" (GHI LỊCH SỬ & THÔNG BÁO GIÁM ĐỐC)
      const withdrawMatch = pathname.match(/^\/api\/quotations\/(\d+)\/withdraw$/);
      if (withdrawMatch && method === 'POST') {
        const id = Number(withdrawMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });
        if (Number(existing.is_deleted || 0) === 1) {
          const blk = getQuoteWriteBlock(existing);
          return sendJson(res, blk.status, { ...blk, quote: formatQuoteRow(existing, showCost) });
        }
        if (existing.status !== 'pending_approval') {
          return sendJson(res, 400, {
            error: `Chỉ báo giá đang ở trạng thái "Chờ duyệt" mới có thể Rút về Đang soạn (hiện tại: ${existing.status}).`
          });
        }
        if (!isCurrentUserPic(existing, currentUser)) {
          const picBlock = buildNotPicBlock(existing, 'rút báo giá về Đang soạn');
          return sendJson(res, picBlock.status, { ...picBlock, quote: formatQuoteRow(existing, showCost) });
        }

        const body = await readJsonBody(req).catch(() => ({}));
        const serverVersion = Number(existing.edit_version || 1);
        if (body.edit_version !== undefined && body.edit_version !== null && Number(body.edit_version) !== serverVersion) {
          const lastEditor = existing.updated_by_name || existing.updated_by || existing.pic_name || 'người dùng khác';
          return sendJson(res, 409, {
            code: 'VERSION_CONFLICT',
            error: `Báo giá đã được cập nhật bởi ${lastEditor}, vui lòng tải lại`,
            updated_by: existing.updated_by || '',
            updated_by_name: lastEditor,
            updated_at: existing.updated_at || '',
            current_version: serverVersion
          });
        }

        const withdrawnAt = nowVN();
        db.prepare(`
          UPDATE quotations
          SET status = 'draft',
              approved_by = NULL,
              approved_at = NULL,
              approval_type = '',
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(currentUser.username, currentUser.full_name, id);

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'WITHDRAW_APPROVAL',
          `Rút báo giá ${updated.quote_number} từ Chờ duyệt về Đang soạn để chỉnh sửa (Người thực hiện: ${currentUser.full_name} lúc ${withdrawnAt})`
        );

        notifyApprovers(currentUser.username, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'withdrawn',
          title: `Rút báo giá ${updated.quote_number} về Đang soạn`,
          message: `${currentUser.full_name} đã rút báo giá ${updated.quote_number} (KH: ${updated.customer_name}) từ Chờ duyệt về Đang soạn để chỉnh sửa lại.`,
          quote_id: updated.id,
          quote_number: updated.quote_number,
          target_tab: 'flow2'
        });
        notifyQuoteStakeholders(updated, currentUser, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'withdrawn',
          title: `Báo giá ${updated.quote_number} đã rút về Đang soạn`,
          message: `${currentUser.full_name} đã rút báo giá ${updated.quote_number} (KH: ${updated.customer_name}) từ Chờ duyệt về Đang soạn lúc ${withdrawnAt}.`,
          quote_id: updated.id,
          quote_number: updated.quote_number,
          target_tab: 'flow2'
        });

        return sendJson(res, 200, { success: true, quote: formatQuoteRow(updated, showCost) });
      }

      // Mã 25: GIÁM ĐỐC BẮT ĐẦU SỬA TRỰC TIẾP & TÙY CHỌN CHUYỂN PHỤ TRÁCH (PIC) KHI BG Ở TRẠNG THÁI CẦN CHỈNH SỬA
      const directorTakeoverMatch = pathname.match(/^\/api\/quotations\/(\d+)\/director-takeover$/);
      if (directorTakeoverMatch && method === 'POST') {
        const id = Number(directorTakeoverMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });

        if (!perms.canApproveQuote) {
          return sendJson(res, 403, { error: 'Chỉ Giám đốc / Quản lý có quyền phê duyệt mới được thực hiện thao tác này.' });
        }

        const writeBlock = getQuoteWriteBlock(existing);
        if (writeBlock) {
          return sendJson(res, writeBlock.status, {
            ...writeBlock,
            quote: formatQuoteRow(existing, showCost)
          });
        }

        if (isBasicFlow(existing)) {
          return sendJson(res, 400, { error: 'Chế độ Giám đốc xử lý gấp chỉ áp dụng cho Báo giá chính thức ở trạng thái Cần chỉnh sửa.' });
        }
        if (existing.status !== 'rejected') {
          return sendJson(res, 400, { error: 'Chỉ áp dụng khi báo giá chính thức đang ở trạng thái Cần chỉnh sửa.' });
        }

        const body = await readJsonBody(req).catch(() => ({}));
        const serverVersion = Number(existing.edit_version || 1);
        if (body.edit_version !== undefined && body.edit_version !== null && Number(body.edit_version) !== serverVersion) {
          const lastEditor = existing.updated_by_name || existing.updated_by || existing.pic_name || 'người dùng khác';
          return sendJson(res, 409, {
            code: 'VERSION_CONFLICT',
            error: `Báo giá đã được cập nhật bởi ${lastEditor}, vui lòng tải lại`,
            updated_by: existing.updated_by || '',
            updated_by_name: lastEditor,
            updated_at: existing.updated_at || '',
            current_version: serverVersion
          });
        }

        // Quyền theo PIC: Khi Giám đốc sửa trực tiếp báo giá Cần chỉnh sửa, PIC BẮT BUỘC chuyển sang Giám đốc để Sales cũ tự động bị khóa!
        const oldPic = resolveQuotePicInfo(existing);
        const prevPicUser = oldPic.username || existing.created_by || '';
        const prevPicName = oldPic.full_name || existing.pic_name || '';
        const nextPicUser = currentUser.username;
        const nextPicName = currentUser.full_name;
        const nextPicPhone = currentUser.phone || existing.pic_phone || '';
        const startedAt = nowVN();

        db.prepare(`
          UPDATE quotations
          SET pic_username = ?,
              pic_name = ?,
              pic_phone = ?,
              director_edit_mode = 1,
              director_edited_by = ?,
              director_edited_by_name = ?,
              director_edited_at = ?,
              previous_pic_username = ?,
              previous_pic_name = ?,
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(
          nextPicUser,
          nextPicName,
          nextPicPhone,
          currentUser.username,
          currentUser.full_name,
          startedAt,
          prevPicUser,
          prevPicName,
          currentUser.username,
          currentUser.full_name,
          id
        );

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        const takeoverChanges = [];
        if (String(prevPicUser || '').toLowerCase() !== String(nextPicUser || '').toLowerCase() || String(prevPicName || '').trim() !== String(nextPicName || '').trim()) {
          takeoverChanges.push({
            group: 'Chuyển giao phụ trách (PIC)',
            field: 'Người phụ trách (PIC)',
            type: 'changed',
            before: `${prevPicName || '—'}${prevPicUser ? ` (@${prevPicUser})` : ''}`,
            after: `${nextPicName} (@${nextPicUser})`
          });
        }
        if (String(existing.pic_phone || '').trim() !== String(nextPicPhone || '').trim()) {
          takeoverChanges.push({
            group: 'Chuyển giao phụ trách (PIC)',
            field: 'SĐT Người phụ trách (PIC)',
            type: 'changed',
            before: existing.pic_phone || '(trống)',
            after: nextPicPhone || '(trống)'
          });
        }
        logAudit(
          currentUser.username,
          currentUser.full_name,
          'DIRECTOR_TAKEOVER_EDIT',
          `[Giám đốc chỉnh sửa và duyệt] Chuyển PIC & bắt đầu sửa trực tiếp báo giá ${updated.quote_number} — Người chuyển: ${currentUser.full_name} (@${currentUser.username}) · Người nhận: ${nextPicName} (@${nextPicUser}) · PIC cũ: ${prevPicName || '—'} (@${prevPicUser || '—'}) · Thời điểm: ${startedAt}`,
          { changes: takeoverChanges }
        );

        // Mã 25(5): Thông báo ngay cho Sales phụ trách trước đó khi Giám đốc nhận PIC & bắt đầu sửa (Sales cũ tự động bị khóa)
        notifyQuoteStakeholders(existing, currentUser, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'director_editing',
          title: `Giám đốc đã nhận PIC và bắt đầu sửa báo giá ${updated.quote_number}`,
          message: `${currentUser.full_name} đã chuyển PIC báo giá ${updated.quote_number} (KH: ${updated.customer_name}) từ "${prevPicName || '—'}" sang "${nextPicName}" lúc ${startedAt}. Quyền chỉnh sửa / gửi duyệt của Sales cũ đã tự động khóa.`,
          quote_id: updated.id,
          quote_number: updated.quote_number,
          target_tab: 'flow2'
        });

        return sendJson(res, 200, { success: true, quote: formatQuoteRow(updated, showCost) });
      }

      // CHUYỂN NGƯỜI PHỤ TRÁCH (PIC) SANG SALES KHÁC HOẶC GIÁM ĐỐC — GHI NGƯỜI CHUYỂN, NGƯỜI NHẬN, THỜI ĐIỂM
      const transferPicMatch = pathname.match(/^\/api\/quotations\/(\d+)\/transfer-pic$/);
      if (transferPicMatch && method === 'POST') {
        const id = Number(transferPicMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });

        if (!perms.canApproveQuote && currentUser.role !== 'admin') {
          return sendJson(res, 403, { error: 'Chỉ Giám đốc / Quản lý / Admin mới có quyền chuyển người phụ trách (PIC) báo giá.' });
        }

        const writeBlock = getQuoteWriteBlock(existing);
        if (writeBlock) {
          return sendJson(res, writeBlock.status, {
            ...writeBlock,
            quote: formatQuoteRow(existing, showCost)
          });
        }

        const body = await readJsonBody(req).catch(() => ({}));
        const serverVersion = Number(existing.edit_version || 1);
        if (body.edit_version !== undefined && body.edit_version !== null && Number(body.edit_version) !== serverVersion) {
          const lastEditor = existing.updated_by_name || existing.updated_by || existing.pic_name || 'người dùng khác';
          return sendJson(res, 409, {
            code: 'VERSION_CONFLICT',
            error: `Báo giá đã được cập nhật bởi ${lastEditor}, vui lòng tải lại`,
            updated_by: existing.updated_by || '',
            updated_by_name: lastEditor,
            updated_at: existing.updated_at || '',
            current_version: serverVersion
          });
        }

        const targetUsername = String(body.target_username || '').trim().toLowerCase();
        if (!targetUsername) {
          return sendJson(res, 400, { error: 'Vui lòng chọn người nhận quyền phụ trách (PIC mới).' });
        }
        const targetUser = db.prepare('SELECT * FROM users WHERE LOWER(username) = ? AND is_active = 1').get(targetUsername);
        if (!targetUser) {
          return sendJson(res, 404, { error: 'Không tìm thấy tài khoản người nhận PIC (hoặc tài khoản đã bị khóa).' });
        }

        const oldPic = resolveQuotePicInfo(existing);
        if (oldPic.username === targetUser.username.toLowerCase()) {
          return sendJson(res, 400, { error: `${targetUser.full_name} hiện đang là PIC của báo giá này.` });
        }

        const targetPerms = parseUserPermissions(targetUser);
        const transferredAt = nowVN();
        const reason = String(body.reason || '').trim();
        const nextPicPhone = targetUser.phone || '';
        const isTargetDirectorRejected = Boolean(
          !isBasicFlow(existing) &&
          existing.status === 'rejected' &&
          targetPerms.canApproveQuote &&
          targetUser.username.toLowerCase() !== String(existing.created_by || '').toLowerCase()
        );
        const nextDirEditMode = isTargetDirectorRejected ? 1 : 0;

        db.prepare(`
          UPDATE quotations
          SET pic_username = ?,
              pic_name = ?,
              pic_phone = ?,
              previous_pic_username = ?,
              previous_pic_name = ?,
              director_edit_mode = ?,
              director_edited_by = ?,
              director_edited_by_name = ?,
              director_edited_at = ?,
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?,
              updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(
          targetUser.username,
          targetUser.full_name,
          nextPicPhone,
          oldPic.username || existing.created_by || '',
          oldPic.full_name || existing.pic_name || '',
          nextDirEditMode,
          isTargetDirectorRejected ? targetUser.username : '',
          isTargetDirectorRejected ? targetUser.full_name : '',
          isTargetDirectorRejected ? transferredAt : '',
          currentUser.username,
          currentUser.full_name,
          id
        );

        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        const transferChanges = [
          {
            group: 'Chuyển giao phụ trách (PIC)',
            field: 'Người phụ trách (PIC)',
            type: 'changed',
            before: `${oldPic.full_name || '—'}${oldPic.username ? ` (@${oldPic.username})` : ''}`,
            after: `${targetUser.full_name} (@${targetUser.username})`
          }
        ];
        if (String(existing.pic_phone || '').trim() !== String(nextPicPhone).trim()) {
          transferChanges.push({
            group: 'Chuyển giao phụ trách (PIC)',
            field: 'SĐT Người phụ trách (PIC)',
            type: 'changed',
            before: existing.pic_phone || '(trống)',
            after: nextPicPhone || '(trống)'
          });
        }

        logAudit(
          currentUser.username,
          currentUser.full_name,
          'TRANSFER_PIC',
          `Chuyển PIC báo giá ${updated.quote_number} — Người chuyển: ${currentUser.full_name} (@${currentUser.username}) · Người nhận: ${targetUser.full_name} (@${targetUser.username}) · PIC cũ: ${oldPic.full_name || '—'} (@${oldPic.username || '—'}) · Thời điểm: ${transferredAt}`,
          { reason, changes: transferChanges }
        );

        // Thông báo cho PIC cũ (đã bị khóa quyền sửa)
        if (oldPic.username && oldPic.username !== currentUser.username.toLowerCase()) {
          createNotification({
            recipient_username: oldPic.username,
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'pic_transferred_out',
            title: `Báo giá ${updated.quote_number} đã chuyển PIC sang ${targetUser.full_name}`,
            message: `${currentUser.full_name} đã chuyển quyền phụ trách (PIC) báo giá ${updated.quote_number} (KH: ${updated.customer_name}) sang ${targetUser.full_name} lúc ${transferredAt}${reason ? ` (Lý do: ${reason})` : ''}. Quyền sửa / lưu / gửi duyệt của bạn đã tự động khóa.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'flow2'
          });
        }
        // Thông báo cho PIC mới (được mở quyền sửa & gửi duyệt)
        if (targetUser.username.toLowerCase() !== currentUser.username.toLowerCase()) {
          createNotification({
            recipient_username: targetUser.username,
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'pic_transferred_in',
            title: `Bạn được chuyển giao PIC báo giá ${updated.quote_number}`,
            message: `${currentUser.full_name} đã chuyển quyền phụ trách (PIC) báo giá ${updated.quote_number} (KH: ${updated.customer_name}) từ ${oldPic.full_name || '—'} sang bạn lúc ${transferredAt}${reason ? ` (Lý do: ${reason})` : ''}. Bạn có thể chỉnh sửa và gửi duyệt bình thường.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'flow2'
          });
        }
        // Thông báo người tạo gốc nếu khác actor, oldPic và targetUser
        const origCreator = String(existing.created_by || '').toLowerCase();
        if (origCreator && origCreator !== currentUser.username.toLowerCase() && origCreator !== oldPic.username && origCreator !== targetUser.username.toLowerCase()) {
          createNotification({
            recipient_username: origCreator,
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'pic_transferred_out',
            title: `Báo giá ${updated.quote_number} đã đổi PIC sang ${targetUser.full_name}`,
            message: `${currentUser.full_name} đã chuyển PIC báo giá ${updated.quote_number} từ ${oldPic.full_name || '—'} sang ${targetUser.full_name} lúc ${transferredAt}.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'flow2'
          });
        }

        return sendJson(res, 200, { success: true, quote: formatQuoteRow(updated, showCost) });
      }

      const statusMatch = pathname.match(/^\/api\/quotations\/(\d+)\/status$/);
      if (statusMatch && method === 'POST') {
        const id = Number(statusMatch[1]);
        const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Không tìm thấy báo giá.' });

        const body = await readJsonBody(req);
        const nextStatus = body.status;

        // Mã 21 & Mã 17: Chặn mọi thay đổi trạng thái trên BG đã xóa mềm, đã hủy, đã thay thế, đã gửi / đã duyệt (chỉ cho approved -> sent)
        const writeBlock = getQuoteWriteBlock(existing, { allowApprovedToSent: true, nextStatus });
        if (writeBlock) {
          return sendJson(res, writeBlock.status, {
            ...writeBlock,
            quote: formatQuoteRow(existing, showCost)
          });
        }

        // Mã 22 & 23: Báo giá căn bản không dùng luồng phê duyệt và không dùng nút "Đánh dấu Đã gửi KH" riêng
        if (isBasicFlow(existing)) {
          if (nextStatus === 'pending_approval' || nextStatus === 'approved') {
            return sendJson(res, 400, { error: 'Báo giá căn bản không cần Giám đốc phê duyệt. Vui lòng dùng nút "Gửi báo giá".' });
          }
          if (nextStatus === 'sent') {
            return sendJson(res, 400, { error: 'Báo giá căn bản vui lòng dùng nút "Gửi báo giá" để xuất file và ghi nhận đã gửi.' });
          }
        }

        // Mã 18: Kiểm tra version nếu client truyền lên
        const serverVersion = Number(existing.edit_version || 1);
        if (body.edit_version !== undefined && body.edit_version !== null && Number(body.edit_version) !== serverVersion) {
          const lastEditor = existing.updated_by_name || existing.updated_by || existing.pic_name || 'người dùng khác';
          return sendJson(res, 409, {
            code: 'VERSION_CONFLICT',
            error: `Báo giá đã được cập nhật bởi ${lastEditor}, vui lòng tải lại`,
            updated_by: existing.updated_by || '',
            updated_by_name: lastEditor,
            updated_at: existing.updated_at || '',
            current_version: serverVersion
          });
        }

        // Mã 20 & Mục 24 (4/12): Phân quyền rõ giữa Sales (gửi duyệt) và Quản lý/Giám đốc (chỉ tự duyệt BG của mình, hoặc duyệt BG của Sales đã Gửi duyệt)
        if ((nextStatus === 'approved' || nextStatus === 'rejected') && !perms.canApproveQuote) {
          return sendJson(res, 403, { error: 'Tài khoản của bạn không có quyền phê duyệt báo giá.' });
        }

        const isPicStatus = isCurrentUserPic(existing, currentUser);

        if (nextStatus === 'approved') {
          if (existing.status !== 'pending_approval' && !isPicStatus) {
            const picBlock = buildNotPicBlock(existing, 'tự phê duyệt khi chưa gửi duyệt');
            return sendJson(res, picBlock.status, {
              ...picBlock,
              quote: formatQuoteRow(existing, showCost)
            });
          }
        }

        if (nextStatus === 'rejected' && existing.status !== 'pending_approval') {
          return sendJson(res, 400, { error: 'Chỉ báo giá đang ở trạng thái Chờ duyệt mới có thể Yêu cầu chỉnh sửa.' });
        }

        if (nextStatus === 'pending_approval') {
          if (perms.canApproveQuote) {
            return sendJson(res, 400, { error: 'Vai trò Quản lý / Giám đốc có quyền tự phê duyệt trực tiếp báo giá chính thức khi là PIC, không cần gửi yêu cầu phê duyệt.' });
          }
          if (!isPicStatus) {
            const picBlock = buildNotPicBlock(existing, 'gửi duyệt');
            return sendJson(res, picBlock.status, { ...picBlock, quote: formatQuoteRow(existing, showCost) });
          }
        }

        if (nextStatus === 'draft' && existing.status === 'pending_approval') {
          if (!isPicStatus) {
            const picBlock = buildNotPicBlock(existing, 'rút về Đang soạn');
            return sendJson(res, picBlock.status, { ...picBlock, quote: formatQuoteRow(existing, showCost) });
          }
        }

        if (nextStatus === 'pending_approval' || nextStatus === 'approved') {
          // Mã 26: Không cho Gửi duyệt hoặc Phê duyệt nếu báo giá chưa chọn Địa điểm giao hàng
          let statusTermsObj = {};
          try { statusTermsObj = JSON.parse(existing.terms_json || '{}'); } catch {}
          const dpStatus = normalizeDeliveryPlaceTerms(statusTermsObj);
          if (!dpStatus.validForSave) {
            return sendJson(res, 400, {
              code: dpStatus.saveCode || 'DELIVERY_PLACE_REQUIRED',
              error: dpStatus.saveError
            });
          }
        }

        if (nextStatus === 'sent') {
          if (existing.status !== 'approved') {
            return sendJson(res, 400, { error: 'Chỉ báo giá chính thức Đã duyệt mới có thể đánh dấu Đã gửi KH.' });
          }
          const isAdmin = currentUser.role === 'admin';
          if (!isPicStatus && !isAdmin && !perms.canApproveQuote) {
            return sendJson(res, 403, { error: 'Chỉ PIC hiện tại hoặc Quản lý/Admin mới có quyền đánh dấu Đã gửi KH.' });
          }
        }

        const isApproving = nextStatus === 'approved';
        const isDirectorEditedApprove = isApproving && !isBasicFlow(existing) && (
          Number(existing.director_edit_mode || 0) === 1 ||
          (existing.status === 'rejected' && isPicStatus && existing.created_by !== currentUser.username)
        );
        const isSelfApprove = isApproving && !isDirectorEditedApprove && isPicStatus && existing.status !== 'pending_approval';
        const keepApprovedInfo = nextStatus === 'sent';
        const approvedBy = isApproving ? currentUser.full_name : (keepApprovedInfo ? existing.approved_by : null);
        const approvedAt = isApproving ? nowVN() : (keepApprovedInfo ? existing.approved_at : null);
        const approvalType = isApproving
          ? (isDirectorEditedApprove ? 'director_edited_approved' : (isSelfApprove ? 'self_approved' : 'approved'))
          : (keepApprovedInfo ? (existing.approval_type || '') : '');
        const nextDirectorEditModeStatus = (isDirectorEditedApprove || Number(existing.director_edit_mode || 0) === 1) ? 1 : 0;
        const nextDirBy = isDirectorEditedApprove ? (existing.director_edited_by || currentUser.username) : (existing.director_edited_by || '');
        const nextDirByName = isDirectorEditedApprove ? (existing.director_edited_by_name || currentUser.full_name) : (existing.director_edited_by_name || '');
        const nextDirAt = isDirectorEditedApprove ? (existing.director_edited_at || nowVN()) : (existing.director_edited_at || '');
        const nextPrevUserStatus = isDirectorEditedApprove ? (existing.previous_pic_username || existing.created_by || '') : (existing.previous_pic_username || '');
        const nextPrevNameStatus = isDirectorEditedApprove ? (existing.previous_pic_name || existing.pic_name || '') : (existing.previous_pic_name || '');

        const isMarkingSent = nextStatus === 'sent';
        const sentAt = isMarkingSent ? nowVN() : (existing.sent_at || '');
        const sentDate = isMarkingSent ? (String(body.sent_date || '').trim() || todayVN()) : (existing.sent_date || '');
        const sentMethod = isMarkingSent ? (String(body.sent_method || '').trim() || 'Email') : (existing.sent_method || '');
        const sentBy = isMarkingSent ? currentUser.full_name : (existing.sent_by || '');

        db.prepare(`
          UPDATE quotations
          SET status = ?, approved_by = ?, approved_at = ?, approval_type = ?,
              director_edit_mode = ?, director_edited_by = ?, director_edited_by_name = ?, director_edited_at = ?,
              previous_pic_username = ?, previous_pic_name = ?,
              sent_at = ?, sent_date = ?, sent_method = ?, sent_by = ?,
              edit_version = COALESCE(edit_version, 1) + 1,
              updated_by = ?, updated_by_name = ?,
              updated_at = datetime('now', '+7 hours')
          WHERE id = ?
        `).run(
          nextStatus, approvedBy, approvedAt, approvalType,
          nextDirectorEditModeStatus, nextDirBy, nextDirByName, nextDirAt,
          nextPrevUserStatus, nextPrevNameStatus,
          sentAt, sentDate, sentMethod, sentBy,
          currentUser.username, currentUser.full_name, id
        );
        const updated = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);

        if (isApproving) {
          if (isDirectorEditedApprove) {
            logAudit(currentUser.username, currentUser.full_name, 'DIRECTOR_EDIT_APPROVE_QUOTE', `[Giám đốc chỉnh sửa và duyệt] Phê duyệt báo giá ${updated.quote_number} của @${updated.created_by} (Người duyệt: ${currentUser.full_name})`);
          } else if (isSelfApprove) {
            logAudit(currentUser.username, currentUser.full_name, 'SELF_APPROVE_QUOTE', `Giám đốc tự duyệt báo giá ${updated.quote_number} (Người duyệt: ${currentUser.full_name})`);
          } else {
            logAudit(currentUser.username, currentUser.full_name, 'APPROVE_QUOTE', `Phê duyệt báo giá ${updated.quote_number} của @${updated.created_by} (Người duyệt: ${currentUser.full_name})`);
          }
        } else if (nextStatus === 'pending_approval') {
          logAudit(currentUser.username, currentUser.full_name, 'SUBMIT_APPROVAL', `Gửi duyệt báo giá ${updated.quote_number} lên Giám đốc`);
        } else if (nextStatus === 'rejected') {
          logAudit(currentUser.username, currentUser.full_name, 'REJECT_QUOTE', `Yêu cầu chỉnh sửa báo giá ${updated.quote_number} (Người duyệt: ${currentUser.full_name})`);
        } else if (nextStatus === 'draft' && existing.status === 'pending_approval') {
          logAudit(currentUser.username, currentUser.full_name, 'WITHDRAW_APPROVAL', `Rút báo giá ${updated.quote_number} từ Chờ duyệt về Đang soạn để chỉnh sửa (Người thực hiện: ${currentUser.full_name})`);
        } else if (isMarkingSent) {
          logAudit(currentUser.username, currentUser.full_name, 'MARK_SENT_QUOTE', `Đánh dấu Đã gửi KH báo giá ${updated.quote_number} (Ngày gửi: ${sentDate}, Cách gửi: ${sentMethod}, Người xác nhận: ${currentUser.full_name})`);
        } else {
          logAudit(currentUser.username, currentUser.full_name, 'STATUS_CHANGE', `Chuyển trạng thái báo giá ${updated.quote_number} -> ${nextStatus}`);
        }

        // Gửi thông báo tự động theo trạng thái phê duyệt báo giá
        const fmtAmt = Math.round(Number(updated.total_after_tax || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        if (nextStatus === 'pending_approval') {
          notifyApprovers(currentUser.username, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'pending_approval',
            title: `Yêu cầu duyệt báo giá ${updated.quote_number}`,
            message: `${currentUser.full_name} gửi duyệt báo giá cho KH ${updated.customer_name} (${fmtAmt} đ).`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'flow2'
          });
        } else if (nextStatus === 'approved') {
          notifyQuoteStakeholders(existing, currentUser, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'approved',
            title: isDirectorEditedApprove
              ? `Giám đốc chỉnh sửa và duyệt báo giá ${updated.quote_number}`
              : `Báo giá ${updated.quote_number} đã được phê duyệt`,
            message: `${currentUser.full_name} ${isDirectorEditedApprove ? 'đã chỉnh sửa và phê duyệt' : 'đã phê duyệt'} báo giá KH ${updated.customer_name} (${fmtAmt} đ). Có thể xuất PDF gửi khách hàng.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'print'
          });
        } else if (nextStatus === 'rejected') {
          notifyQuoteStakeholders(updated, currentUser, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'rejected',
            title: `Báo giá ${updated.quote_number} cần chỉnh sửa`,
            message: `${currentUser.full_name} yêu cầu chỉnh sửa lại báo giá KH ${updated.customer_name}.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'flow2'
          });
        } else if (nextStatus === 'draft' && existing.status === 'pending_approval') {
          notifyApprovers(currentUser.username, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'withdrawn',
            title: `Rút báo giá ${updated.quote_number} về Đang soạn`,
            message: `${currentUser.full_name} đã rút báo giá ${updated.quote_number} (KH: ${updated.customer_name}) từ Chờ duyệt về Đang soạn để chỉnh sửa lại.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'flow2'
          });
        } else if (nextStatus === 'sent') {
          notifyApprovers(currentUser.username, {
            actor_username: currentUser.username,
            actor_name: currentUser.full_name,
            type: 'sent',
            title: `Đã gửi KH báo giá ${updated.quote_number}`,
            message: `${currentUser.full_name} đã xác nhận gửi báo giá cho KH ${updated.customer_name} (${fmtAmt} đ) qua ${sentMethod} ngày ${sentDate}.`,
            quote_id: updated.id,
            quote_number: updated.quote_number,
            target_tab: 'quotes'
          });
          if (updated.created_by && updated.created_by !== currentUser.username) {
            createNotification({
              recipient_username: updated.created_by,
              actor_username: currentUser.username,
              actor_name: currentUser.full_name,
              type: 'sent',
              title: `Báo giá ${updated.quote_number} đã gửi Khách hàng`,
              message: `${currentUser.full_name} đã đánh dấu báo giá KH ${updated.customer_name} là Đã gửi KH (${sentMethod} - ${sentDate}).`,
              quote_id: updated.id,
              quote_number: updated.quote_number,
              target_tab: 'quotes'
            });
          }
        }

        return sendJson(res, 200, formatQuoteRow(updated, showCost));
      }

      // --- CATALOG CRUD ---
      if (pathname === '/api/catalog/models' && method === 'POST') {
        if (!perms.canManageCatalog) return sendJson(res, 403, { error: 'Bạn không có quyền quản lý danh mục Model.' });
        const b = await readJsonBody(req);
        const tc = Number(b.tower_cost || 0);
        const tb = Number(b.tower_base || tc * 2);
        const fc = Number(b.fan_cost || 0);
        const fb = Number(b.fan_base || fc * 2);
        const pc = Number(b.pump_cost || 0);
        const pb = Number(b.pump_base || pc * 2);
        const pnc = Number(b.panel_cost || 0);
        const pnb = Number(b.panel_base || pnc * 2);
        const sc = Number(b.stage_cost || 0);
        const sb = Number(b.stage_base || sc * 2);
        const mc = Number(b.mgmt_cost || Math.round((tc + fc + pc + pnc + sc) * 0.05));
        const mb = Number(b.mgmt_base || Math.round((tb + fb + pb + pnb + sb) * 0.05));
        const totCost = tc + fc + pc + pnc + sc + mc;
        const totBase = tb + fb + pb + pnb + sb + mb;
        const dims = getTowerDimensionHint(b.product_line || 'FSW 1.0L', b.model_code || '80');
        const specs = b.specs || {
          tower_dim: dims.towerDim,
          stack_dim: dims.stackDim,
          material: 'FRP',
          pump_spec: getPumpSpecHint(b.pump_model),
          fan_spec: `${(Number(b.flow_rate || 0) * 60).toLocaleString('en-US')} CMH   ${b.fan_pressure_pa || 1000} Pa   ${b.motor_kw || 1.5} Kw, 3phase ,380V,50Hz, 4P,IE3`
        };

        const info = db.prepare(`
          INSERT INTO tower_models (
            product_line, model_code, flow_rate, flow_cmh,
            tower_cost, tower_base, fan_model, motor_kw, fan_pressure_pa, fan_cost, fan_base,
            pump_model, pump_cost, pump_base, panel_cost, panel_base,
            stage_cost, stage_base, mgmt_cost, mgmt_base, total_cost, total_base, specs_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          b.product_line, String(b.model_code), Number(b.flow_rate || 0), Math.round(Number(b.flow_rate || 0) * 60),
          tc, tb, b.fan_model || '', Number(b.motor_kw || 0), Number(b.fan_pressure_pa || 0), fc, fb,
          b.pump_model || '', pc, pb, pnc, pnb, sc, sb, mc, mb, totCost, totBase, JSON.stringify(specs)
        );
        const row = db.prepare('SELECT * FROM tower_models WHERE id = ?').get(info.lastInsertRowid);
        logAudit(currentUser.username, currentUser.full_name, 'ADD_MODEL', `Thêm Model ${row.product_line} - ${row.model_code}`);
        return sendJson(res, 201, formatModelRow(row, showCost));
      }

      if (pathname === '/api/catalog/equipment' && method === 'POST') {
        if (!perms.canManageCatalog) return sendJson(res, 403, { error: 'Bạn không có quyền quản lý danh mục Thiết bị.' });
        const b = await readJsonBody(req);
        const info = db.prepare(`
          INSERT INTO equipment_catalog (
            category, code, name_jp, name_vi, specs, unit,
            cost_price, base_price, is_default_included, default_qty, origin_note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          b.category || 'option',
          b.code || `EQ-${Date.now().toString().slice(-4)}`,
          b.name_jp || '',
          b.name_vi,
          b.specs || '',
          b.unit || 'Pc/Cái',
          b.cost_price !== null && b.cost_price !== '' ? Number(b.cost_price) : null,
          b.base_price !== null && b.base_price !== '' ? Number(b.base_price) : null,
          b.is_default_included ? 1 : 0,
          Number(b.default_qty || 1),
          b.origin_note || ''
        );
        const row = db.prepare('SELECT * FROM equipment_catalog WHERE id = ?').get(info.lastInsertRowid);
        logAudit(currentUser.username, currentUser.full_name, 'ADD_EQUIP', `Thêm thiết bị ${row.name_vi}`);
        return sendJson(res, 201, formatEquipRow(row, showCost));
      }

      const equipIdMatch = pathname.match(/^\/api\/catalog\/equipment\/(\d+)$/);
      if (equipIdMatch && method === 'DELETE') {
        if (!perms.canManageCatalog) return sendJson(res, 403, { error: 'Bạn không có quyền xóa Thiết bị.' });
        db.prepare('DELETE FROM equipment_catalog WHERE id = ?').run(Number(equipIdMatch[1]));
        return sendJson(res, 200, { success: true });
      }

      // --- EXCEL IMPORT / EXPORT ---
      if (pathname === '/api/catalog/import-excel' && method === 'POST') {
        if (!perms.canManageCatalog) return sendJson(res, 403, { error: 'Bạn không có quyền Import Excel.' });
        const body = await readJsonBody(req);
        let targetPath = path.join(__dirname, '..', 'tài_liệu_từ_khách_hàng', 'Data báo giá.xlsx');
        let tempCreated = false;

        if (body.fileBase64) {
          targetPath = path.join(os.tmpdir(), `kkvn_upload_${Date.now()}.xlsx`);
          fs.writeFileSync(targetPath, Buffer.from(body.fileBase64, 'base64'));
          tempCreated = true;
        } else if (!fs.existsSync(targetPath)) {
          return sendJson(res, 400, { error: 'Không tìm thấy file Excel mặc định trên máy chủ. Vui lòng chọn file .xlsx để tải lên.' });
        }

        const parsed = parseCatalogExcelFile(targetPath);
        if (tempCreated) {
          try { fs.unlinkSync(targetPath); } catch {}
        }

        if (parsed.models && parsed.models.length > 0) {
          db.exec('DELETE FROM tower_models;');
          const insModel = db.prepare(`
            INSERT INTO tower_models (
              product_line, model_code, flow_rate, flow_cmh,
              tower_cost, tower_base, fan_model, motor_kw, fan_pressure_pa, fan_cost, fan_base,
              pump_model, pump_cost, pump_base, panel_cost, panel_base,
              stage_cost, stage_base, mgmt_cost, mgmt_base, total_cost, total_base, specs_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (const m of parsed.models) {
            const dims = getTowerDimensionHint(m.product_line, m.model_code);
            const specs = {
              tower_dim: dims.towerDim,
              stack_dim: dims.stackDim,
              material: 'FRP',
              pump_spec: getPumpSpecHint(m.pump_model),
              fan_spec: `${(m.flow_rate * 60).toLocaleString('en-US')} CMH   ${m.fan_pressure_pa} Pa   ${m.motor_kw} Kw, 3phase ,380V,50Hz, 4P,IE3`
            };
            insModel.run(
              m.product_line, String(m.model_code), m.flow_rate, m.flow_cmh,
              m.tower_cost, m.tower_base, m.fan_model, m.motor_kw, m.fan_pressure_pa, m.fan_cost, m.fan_base,
              m.pump_model, m.pump_cost, m.pump_base, m.panel_cost, m.panel_base,
              m.stage_cost, m.stage_base, m.mgmt_cost, m.mgmt_base, m.total_cost, m.total_base,
              JSON.stringify(specs)
            );
          }
        }

        if (parsed.instruments && parsed.instruments.length > 0) {
          const updInst = db.prepare('UPDATE equipment_catalog SET base_price = ?, cost_price = ? WHERE name_vi = ?');
          for (const inst of parsed.instruments) {
            const bp = inst.base_price;
            const cp = bp ? Math.round(bp / 2) : null;
            updInst.run(bp, cp, inst.name_vi);
          }
        }

        logAudit(currentUser.username, currentUser.full_name, 'IMPORT_EXCEL', `Đồng bộ ${parsed.models?.length || 0} model từ file Excel`);
        notifyAllActiveUsers(currentUser.username, {
          actor_username: currentUser.username,
          actor_name: currentUser.full_name,
          type: 'catalog',
          title: 'Đã cập nhật Bảng giá Sản phẩm & Dịch vụ',
          message: `${currentUser.full_name} vừa đồng bộ ${parsed.models?.length || 0} model tháp từ file Excel.`,
          target_tab: 'catalog'
        });
        return sendJson(res, 200, {
          success: true,
          importedModelsCount: parsed.models ? parsed.models.length : 0,
          importedInstrumentsCount: parsed.instruments ? parsed.instruments.length : 0
        });
      }

      if (pathname === '/api/catalog/export-excel' && method === 'GET') {
        const models = db.prepare('SELECT * FROM tower_models ORDER BY id ASC').all();
        const instruments = db.prepare("SELECT * FROM equipment_catalog WHERE category = 'instrument' ORDER BY id ASC").all();
        const xlsxBuf = buildCatalogExcelBuffer(models, instruments);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="Data_bao_gia_Kyowa_Kako.xlsx"'
        });
        return res.end(xlsxBuf);
      }

      return sendJson(res, 404, { error: 'API route not found' });
    }

    // =========================================================================
    // STATIC FILES (Tự chống cache Cloudflare & trình duyệt cho HTML/JS/CSS)
    // =========================================================================
    let relPath = pathname === '/' ? '/index.html'
      : (pathname === '/huong-dan' || pathname === '/huong-dan/') ? '/huong-dan.html'
      : decodeURIComponent(pathname);
    const safePath = path.normalize(relPath).replace(/^(\.\.[\/\\])+/, '');
    const filePath = path.join(PUBLIC_DIR, safePath);

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';

      // Riêng index.html: tự động gắn ?v=<mtime> vào /styles.css & /app.js và tắt cache để nhận code mới ngay khi F5
      if (path.basename(filePath).toLowerCase() === 'index.html') {
        const cssPath = path.join(PUBLIC_DIR, 'styles.css');
        const jsPath = path.join(PUBLIC_DIR, 'app.js');
        const cssVer = fs.existsSync(cssPath) ? Math.floor(fs.statSync(cssPath).mtimeMs) : Date.now();
        const jsVer = fs.existsSync(jsPath) ? Math.floor(fs.statSync(jsPath).mtimeMs) : Date.now();
        const html = fs.readFileSync(filePath, 'utf-8')
          .replace('href="/styles.css"', `href="/styles.css?v=${cssVer}"`)
          .replace('src="/app.js"', `src="/app.js?v=${jsVer}"`);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': mime,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0'
        });
        return res.end(html);
      }

      const isAppBundle = (ext === '.html' ||
        safePath === '\\app.js' || safePath === '/app.js' || safePath === 'app.js' ||
        safePath === '\\styles.css' || safePath === '/styles.css' || safePath === 'styles.css');
      const cacheHeaders = isAppBundle
        ? {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
          }
        : { 'Cache-Control': 'public, max-age=86400' };

      res.writeHead(200, { ...SECURITY_HEADERS, ...cacheHeaders, 'Content-Type': mime });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

if (HOST) {
  server.listen(PORT, HOST, () => {
    console.log(`Kyowa Kako Quotation App running at http://${HOST}:${PORT}`);
  });
} else {
  server.listen(PORT, () => {
    console.log(`Kyowa Kako Quotation App running at http://localhost:${PORT}`);
  });
}
