import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'lab'
export const ENTITY = '分析报告'
export const NAME = '分析报告'
export const OPERATION_TERM = "生成报告"
export const FIELDS = ["样本编号", "检测指标", "分析方法", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["样本编号", "检测指标", "分析方法"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"生成报告": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// === 跨模块业务逻辑 ===

/** 获取分析报告对应样本的流转记录（消费者：lab→transfer） */
export function getTransferForLabSample(sampleCode: string): EntryRow[] {
  return listRows('transfer').filter((r) =>
    String(r['样品编号']).includes(sampleCode.substring(0, 6))
  )
}

/** 获取分析报告对应样本的水质原始记录（消费者：lab→water） */
export function getWaterRecordsForLabSample(sampleCode: string): EntryRow[] {
  return listRows('water').filter((r) =>
    String(r['登记编号']).includes(sampleCode.substring(1, 5))
  )
}

/** 生成分析报告后触发审核（写入者：lab→audit） */
export function createAuditForLabReport(labRow: EntryRow): EntryRow | null {
  if (labRow.status !== '已确认') return null
  const auditRows = listRows('audit')
  const id = Math.max(0, ...auditRows.map((r) => Number(r.id) || 0)) + 1
  const audit: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: false,
    审核编号: `AUDIT-${String(id).padStart(4, '0')}`,
    审核结论: '待审核',
    审核日期: new Date().toISOString().slice(0, 10),
    登记编号: `AUDIT-${String(id).padStart(4, '0')}`,
    负责人: String(labRow['负责人'] || '审核组'),
    生效版本: `v1.${id}`,
    附注: `关联分析报告 ${labRow['样本编号']}`,
  }
  saveRows('audit', [...auditRows, audit])
  return audit
}

