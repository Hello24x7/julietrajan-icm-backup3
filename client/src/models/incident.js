export const statuses = ['New', 'InProgress', 'OnHold', 'Resolved', 'Closed'];
export const priorities = ['Critical', 'High', 'Medium', 'Low'];
export const categories = ['Application', 'Hardware', 'Network', 'Security', 'Access', 'Other'];
export const overdueThresholdHours = 24;
export const label = (value) => ({ InProgress: 'In progress', OnHold: 'On hold' }[value] ?? value);
export const isActive = (incident) => !['Resolved', 'Closed'].includes(incident.status);
export const isOverdue = (incident, now = Date.now()) => {
  if (!isActive(incident)) return false;
  const updatedAt = new Date(incident.updatedAt).getTime();
  return Number.isFinite(updatedAt) && updatedAt < now - overdueThresholdHours * 60 * 60 * 1000;
};
export const emptyIncident = () => ({
  title: '', description: '', priority: 'Medium', category: 'Application',
  reportedBy: '', assignedTo: '', status: 'New',
});
export const formatDate = (value) => new Date(value).toLocaleString(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
