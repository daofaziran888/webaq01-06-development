import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'air'
export const ENTITY = '气体分析'
export const NAME = '气体分析'
export const OPERATION_TERM = "提交分析"
export const FIELDS = ["监测点位", "二氧化硫", "氮氧化物", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["监测点位", "二氧化硫", "氮氧化物"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"提交分析": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

// 气体指标阈值
export const SO2_THRESHOLD = 0.5  // mg/m³
export const NOX_THRESHOLD = 0.25 // mg/m³

/** 检查气体分析是否超标 */
export function isAirExceeding(row: EntryRow): { so2: boolean; nox: boolean; overall: boolean } {
  const so2 = parseFloat(String(row['二氧化硫'] || '0'))
  const nox = parseFloat(String(row['氮氧化物'] || '0'))
  const so2High = !isNaN(so2) && so2 > SO2_THRESHOLD
  const noxHigh = !isNaN(nox) && nox > NOX_THRESHOLD
  return { so2: so2High, nox: noxHigh, overall: so2High || noxHigh }
}

/** 气体分析确认时触发报警（写入者：air→alert） */
export function checkAirAndAlert(airRow: EntryRow): EntryRow | null {
  const exceeding = isAirExceeding(airRow)
  if (!exceeding.overall) return null
  const alertRows = listRows('alert')
  const id = Math.max(0, ...alertRows.map((r) => Number(r.id) || 0)) + 1
  const parts: string[] = []
  if (exceeding.so2) parts.push(`SO2超标(${airRow['二氧化硫']})`)
  if (exceeding.nox) parts.push(`NOx超标(${airRow['氮氧化物']})`)
  const alert: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: true,
    监测项目: `气体-${airRow['监测点位'] || '未知点位'}`,
    超标倍数: parts.join('；'),
    通知对象: String(airRow['负责人'] || '监控中心'),
    登记编号: `ALRT-${String(id).padStart(4, '0')}`,
    负责人: String(airRow['负责人'] || '系统'),
    生效版本: `v1.${id}`,
    附注: `由气体分析#${airRow.id}自动触发`,
  }
  saveRows('alert', [...alertRows, alert])
  return alert
}

/** 获取点位气体趋势 */
export function airTrendForPoint(pointName: string): { avgSo2: number; avgNox: number; count: number } {
  const recs = listRows('air').filter((r) => String(r['监测点位']).includes(pointName) && r.status === '已确认')
  if (recs.length === 0) return { avgSo2: 0, avgNox: 0, count: 0 }
  let totalSo2 = 0, totalNox = 0, valid = 0
  for (const r of recs) {
    const so2 = parseFloat(String(r['二氧化硫'] || 'NaN'))
    const nox = parseFloat(String(r['氮氧化物'] || 'NaN'))
    if (!isNaN(so2) && !isNaN(nox)) { totalSo2 += so2; totalNox += nox; valid++ }
  }
  return { avgSo2: valid > 0 ? totalSo2 / valid : 0, avgNox: valid > 0 ? totalNox / valid : 0, count: valid }
}