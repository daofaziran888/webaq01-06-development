import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'noise'
export const ENTITY = '噪声监测'
export const NAME = '噪声监测'
export const OPERATION_TERM = "记录噪声"
export const FIELDS = ["监测点位", "分贝读数", "监测时段", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["监测点位", "分贝读数", "监测时段"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"记录噪声": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

// 噪声超标阈值（分贝）
export const NOISE_THRESHOLD_DB = 70

/** 检查噪声记录是否超标 */
export function isNoiseExceeding(row: EntryRow): boolean {
  const db = parseFloat(String(row['分贝读数'] || '0'))
  return !isNaN(db) && db > NOISE_THRESHOLD_DB
}

/** 噪声记录确认时触发超标报警（写入者：noise→alert） */
export function checkNoiseAndAlert(noiseRow: EntryRow): EntryRow | null {
  if (!isNoiseExceeding(noiseRow)) return null
  const alertRows = listRows('alert')
  const id = Math.max(0, ...alertRows.map((r) => Number(r.id) || 0)) + 1
  const alert: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: true,
    监测项目: `噪声-${noiseRow['监测点位'] || '未知点位'}`,
    超标倍数: `分贝读数 ${noiseRow['分贝读数']}dB 超过阈值 ${NOISE_THRESHOLD_DB}dB`,
    通知对象: String(noiseRow['负责人'] || '监控中心'),
    登记编号: `ALRT-${String(id).padStart(4, '0')}`,
    负责人: String(noiseRow['负责人'] || '系统'),
    生效版本: `v1.${id}`,
    附注: `由噪声记录#${noiseRow.id}自动触发`,
  }
  saveRows('alert', [...alertRows, alert])
  return alert
}

/** 获取点位噪声趋势 */
export function noiseTrendForPoint(pointName: string): { avgDb: number; maxDb: number; count: number } {
  const recs = listRows('noise').filter((r) => String(r['监测点位']).includes(pointName) && r.status === '已确认')
  if (recs.length === 0) return { avgDb: 0, maxDb: 0, count: 0 }
  let total = 0, max = 0, valid = 0
  for (const r of recs) {
    const db = parseFloat(String(r['分贝读数'] || 'NaN'))
    if (!isNaN(db)) {
      total += db
      if (db > max) max = db
      valid++
    }
  }
  return { avgDb: valid > 0 ? total / valid : 0, maxDb: max, count: valid }
}