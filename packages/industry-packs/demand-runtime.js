"use strict";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function daysBetween(from, to = new Date()) {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000));
}

function limitItems(items, max = 5) {
  return asArray(items).filter(Boolean).slice(0, max);
}

function createItem(type, title, detail, severity = "medium", meta = {}) {
  return {
    type,
    title,
    detail,
    severity,
    meta,
  };
}

function buildCommerceOperationsReport(input = {}) {
  const conversationRows = asArray(input.conversationRows);
  const afterSalesRows = asArray(input.afterSalesRows);
  const inventoryRows = asArray(input.inventoryRows);
  const orderRows = asArray(input.orderRows);
  const reviewRows = asArray(input.reviewRows);
  const leadRows = asArray(input.leadRows);
  const productRows = asArray(input.productRows);
  const risks = [];
  const opportunities = [];
  const todos = [];

  for (const row of conversationRows) {
    const riskLevel = String(row.riskLevel || row.risk || "").toLowerCase();
    const sentiment = String(row.sentiment || "").toLowerCase();
    if (["high", "critical"].includes(riskLevel) || ["negative", "angry"].includes(sentiment) || row.requiresHuman === true) {
      risks.push(createItem(
        "customer_service_risk",
        "Customer service handoff required",
        `${row.customerName || row.customerId || "customer"} conversation requires a human review.`,
        riskLevel === "critical" ? "critical" : "high",
        row,
      ));
      todos.push(createItem("human_handoff", "Assign customer-service owner", "Review the cited conversation and prepare a policy-grounded reply.", "high", row));
    }
  }

  for (const row of afterSalesRows) {
    const riskLevel = String(row.riskLevel || row.risk || "").toLowerCase();
    const escalation = row.compensationThreat === true
      || row.platformIntervention === true
      || row.badReviewThreat === true
      || ["high", "critical"].includes(riskLevel);
    if (escalation) {
      risks.push(createItem(
        "after_sales_escalation",
        "After-sales escalation",
        `${row.orderNo || row.ticketId || "after-sales case"} requires human approval and evidence review.`,
        riskLevel === "critical" ? "critical" : "high",
        row,
      ));
      todos.push(createItem("after_sales_ticket", "Create reviewed after-sales ticket", "Collect order, conversation, media, policy, and approval evidence before any compensation action.", "high", row));
    }
  }

  for (const row of inventoryRows) {
    const available = toNumber(row.available);
    const reserved = toNumber(row.reserved);
    const dailySales = toNumber(row.dailySales);
    const daysInStock = toNumber(row.daysInStock);
    const sku = row.sku || row.productName || "unknown sku";
    if (available < reserved) {
      risks.push(createItem("oversell_risk", "Oversell risk", `${sku} has ${available} available but ${reserved} reserved.`, "high", row));
    } else if (available <= 0) {
      risks.push(createItem("stockout", "Stockout", `${sku} is out of stock.`, "high", row));
    } else if (dailySales > 0 && available / dailySales < 2) {
      risks.push(createItem("low_stock", "Low stock", `${sku} has less than two days of stock.`, "medium", row));
    }
    if (daysInStock >= 45 && available > 0) {
      opportunities.push(createItem("aged_inventory", "Aged inventory promotion", `${sku} has stayed in stock for ${daysInStock} days.`, "medium", row));
    }
  }

  for (const row of orderRows) {
    const refundRate = toNumber(row.refundRate);
    const abnormalOrders = toNumber(row.abnormalOrders);
    const orderId = row.orderNo || row.id || "unknown order";
    if (refundRate >= 0.15) {
      risks.push(createItem("refund_rate", "Refund rate anomaly", `${orderId} refund rate is ${(refundRate * 100).toFixed(1)}%.`, "high", row));
    }
    if (abnormalOrders > 0) {
      risks.push(createItem("abnormal_order", "Abnormal order", `${orderId} has ${abnormalOrders} abnormal order signal(s).`, "medium", row));
    }
  }

  for (const row of reviewRows) {
    const badReviews = toNumber(row.badReviews);
    if (badReviews > 0) {
      risks.push(createItem("bad_review", "Bad review risk", `${row.productName || row.storeName || "store"} has ${badReviews} new bad review(s).`, "high", row));
      todos.push(createItem("review_followup", "Follow up bad review", "Create a service ticket and prepare a compliant reply.", "high", row));
    }
  }

  for (const row of leadRows) {
    const hours = toNumber(row.unfollowedHours);
    if (hours >= 24) {
      risks.push(createItem("unfollowed_lead", "Lead not followed", `${row.customerName || "customer"} has not been followed for ${hours} hours.`, "medium", row));
      todos.push(createItem("lead_followup", "Follow up customer lead", "Send a concise follow-up or assign to operator.", "medium", row));
    }
  }

  for (const product of productRows) {
    if (product.competitorPrice && product.price) {
      const gap = toNumber(product.price) - toNumber(product.competitorPrice);
      if (gap > 0) {
        opportunities.push(createItem("price_watch", "Competitor price advantage", `${product.name || product.sku} is ${gap.toFixed(2)} above competitor price.`, "medium", product));
      }
    }
    if (product.campaign) {
      opportunities.push(createItem("campaign_talk_track", "Campaign talk track", `${product.name || product.sku} can use campaign: ${product.campaign}.`, "low", product));
    }
  }

  return {
    pack: "commerce",
    risks: limitItems(risks, 5),
    opportunities: limitItems(opportunities, 5),
    todos: limitItems(todos, 5),
    sourceCounts: {
      conversationRows: conversationRows.length,
      afterSalesRows: afterSalesRows.length,
      inventoryRows: inventoryRows.length,
      orderRows: orderRows.length,
      reviewRows: reviewRows.length,
      leadRows: leadRows.length,
      productRows: productRows.length,
    },
  };
}

function buildProductOperationsBrief(input = {}) {
  const product = input.product || {};
  const competitor = input.competitor || {};
  const price = toNumber(product.price);
  const competitorPrice = toNumber(competitor.price);
  const priceGap = price && competitorPrice ? price - competitorPrice : 0;
  const productName = product.name || product.sku || "product";
  return {
    productName,
    copy: `${productName}: ${product.sellingPoint || "clear value proposition"}${product.audience ? ` for ${product.audience}` : ""}.`,
    priceWatch: {
      productPrice: price,
      competitorPrice,
      gap: priceGap,
      advice: priceGap > 0 ? "Prepare promotion or value-based explanation." : "Keep price advantage and monitor competitor changes.",
    },
    campaignTalkTracks: limitItems([
      product.campaign ? `${product.campaign}: explain benefit and deadline.` : "",
      product.inventory ? `Inventory: ${product.inventory} units available.` : "",
      product.afterSalePolicy ? `After-sales: ${product.afterSalePolicy}.` : "",
    ], 5),
  };
}

function buildManufacturingExceptionReport(input = {}) {
  const orders = asArray(input.orders);
  const materials = asArray(input.materials);
  const equipment = asArray(input.equipment);
  const quality = asArray(input.quality);
  const reconciliation = asArray(input.reconciliation);
  const risks = [];
  const todos = [];

  for (const order of orders) {
    const progress = toNumber(order.progress);
    const dueAt = new Date(order.dueAt || order.deliveryDate || 0);
    const overdue = dueAt.getTime() && dueAt.getTime() < Date.now() && progress < 100;
    if (overdue || order.status === "delayed") {
      risks.push(createItem("late_delivery", "Late delivery risk", `${order.orderNo || order.id} progress is ${progress}% and delivery is at risk.`, "high", order));
      todos.push(createItem("production_followup", "Production follow-up", "Ask production owner for recovery plan and new ETA.", "high", order));
    }
  }

  for (const material of materials) {
    const onHand = toNumber(material.onHand);
    const required = toNumber(material.required);
    if (required > onHand) {
      risks.push(createItem("material_shortage", "Material shortage", `${material.materialCode || material.name} needs ${required} but has ${onHand}.`, "high", material));
      todos.push(createItem("purchase_followup", "Purchase follow-up", "Confirm supplier ETA and affected work orders.", "high", material));
    }
  }

  for (const item of equipment) {
    if (["down", "maintenance_overdue", "fault"].includes(String(item.status || "").toLowerCase())) {
      risks.push(createItem("equipment_exception", "Equipment exception", `${item.name || item.id} status is ${item.status}.`, "high", item));
      todos.push(createItem("maintenance_ticket", "Create maintenance ticket", "Assign maintenance owner and record downtime.", "high", item));
    }
  }

  for (const item of quality) {
    const failed = toNumber(item.failed);
    if (failed > 0 || String(item.status || "").toLowerCase() === "failed") {
      risks.push(createItem("quality_issue", "Quality issue", `${item.batchNo || item.id} has ${failed || 1} failed inspection(s).`, "medium", item));
    }
  }

  for (const item of reconciliation) {
    const diff = Math.abs(toNumber(item.invoiceAmount) - toNumber(item.orderAmount));
    if (diff > 0.01 || String(item.status || "").toLowerCase() === "mismatch") {
      risks.push(createItem("reconciliation_mismatch", "Reconciliation mismatch", `${item.billNo || item.id} amount diff is ${diff.toFixed(2)}.`, "medium", item));
      todos.push(createItem("finance_check", "Finance check", "Verify order, invoice, and payment records.", "medium", item));
    }
  }

  return {
    pack: "manufacturing",
    risks: limitItems(risks, 5),
    todos: limitItems(todos, 5),
    sourceCounts: {
      orders: orders.length,
      materials: materials.length,
      equipment: equipment.length,
      quality: quality.length,
      reconciliation: reconciliation.length,
    },
  };
}

function buildLocalServiceDailyList(input = {}) {
  const appointments = asArray(input.appointments);
  const customers = asArray(input.customers);
  const reviews = asArray(input.reviews);
  const staffShifts = asArray(input.staffShifts);
  const risks = [];
  const opportunities = [];
  const todos = [];

  for (const appointment of appointments) {
    if (["unconfirmed", "reschedule_requested", "no_show_risk"].includes(String(appointment.status || "").toLowerCase())) {
      risks.push(createItem("appointment_risk", "Appointment needs attention", `${appointment.customerName || "customer"} appointment status is ${appointment.status}.`, "medium", appointment));
      todos.push(createItem("appointment_followup", "Confirm appointment", "Send reminder or call customer before the visit.", "medium", appointment));
    }
  }

  for (const customer of customers) {
    const noFollowDays = daysBetween(customer.lastFollowupAt || customer.lastContactAt);
    const dormantDays = daysBetween(customer.lastVisitAt);
    if (noFollowDays >= 2 && customer.intent === "lead") {
      risks.push(createItem("missed_lead", "Lead not followed", `${customer.name || "customer"} has not been followed for ${noFollowDays} days.`, "high", customer));
      todos.push(createItem("lead_followup", "Follow up lead", "Send a short next-step message and assign owner.", "high", customer));
    }
    if (dormantDays >= 45) {
      opportunities.push(createItem("member_reactivation", "Dormant member reactivation", `${customer.name || "member"} has been dormant for ${dormantDays} days.`, "medium", customer));
    }
  }

  for (const review of reviews) {
    if (toNumber(review.rating, 5) <= 2 || String(review.sentiment || "").toLowerCase() === "negative") {
      risks.push(createItem("negative_review", "Negative review risk", `${review.customerName || "customer"} left a negative review.`, "high", review));
      todos.push(createItem("review_reply", "Prepare review response", "Draft apology, collect facts, and escalate if needed.", "high", review));
    }
  }

  const ownerBySlot = new Map();
  for (const shift of staffShifts) {
    const key = `${shift.date || ""}:${shift.slot || shift.time || ""}`;
    const current = ownerBySlot.get(key) || [];
    current.push(shift);
    ownerBySlot.set(key, current);
  }
  for (const [slot, shifts] of ownerBySlot.entries()) {
    if (shifts.length > 1) {
      risks.push(createItem("shift_conflict", "Shift conflict", `${slot} has ${shifts.length} overlapping staff shifts.`, "medium", { slot, shifts }));
    }
  }

  return {
    pack: "local_service",
    risks: limitItems(risks, 5),
    opportunities: limitItems(opportunities, 5),
    todos: limitItems(todos, 5),
    sourceCounts: {
      appointments: appointments.length,
      customers: customers.length,
      reviews: reviews.length,
      staffShifts: staffShifts.length,
    },
  };
}

module.exports = {
  buildCommerceOperationsReport,
  buildManufacturingExceptionReport,
  buildLocalServiceDailyList,
  buildProductOperationsBrief,
};
