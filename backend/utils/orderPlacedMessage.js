function formatOrderPlacedMessage(order) {
  const expected = new Date(order?.deliveryTime);
  const placed = new Date(order?.createdAt);
  const prefix = `Order ${order?.orderId || ""} is confirmed. Your estimated delivery is`;
  if (!order?.deliveryTime || !Number.isFinite(expected.getTime())) return `${prefix} being scheduled.`;
  const time = expected.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
  if (!order?.createdAt || !Number.isFinite(placed.getTime())) return `${prefix} at ${time}.`;
  const minutes = Math.max(0, Math.round((expected.getTime() - placed.getTime()) / 60000));
  return `${prefix} in ${minutes} ${minutes === 1 ? "min" : "mins"} at ${time}.`;
}

module.exports = { formatOrderPlacedMessage };
