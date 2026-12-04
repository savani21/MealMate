function formatOrderPlacedMessage(order) {
  const prefix = `Order ${order?.orderId || ""} is confirmed. Your estimated delivery is`;
  const delivery = new Date(order?.deliveryTime || NaN);
  if (!Number.isFinite(delivery.getTime())) return `${prefix} being scheduled.`;
  const created = new Date(order?.createdAt || Date.now());
  const minutes = Math.max(1, Math.round((delivery.getTime() - created.getTime()) / 60000));
  const time = delivery.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${prefix} in ${minutes} ${minutes === 1 ? "min" : "mins"} at ${time}.`;
}

module.exports = { formatOrderPlacedMessage };
