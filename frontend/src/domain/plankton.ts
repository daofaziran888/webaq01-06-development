import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'plankton'
export const ENTITY = '浮游生物'
export const NAME = '浮游生物'
export const OPERATION_TERM = "登记观察"
export const FIELDS = ["采样编号", "优势种群", "密度计数", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["采样编号", "优势种群", "密度计数"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记观察": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

// 浮游生物密度高阈值
export const PLANKTON_DENSITY_HIGH = 10000

/** 检查浮游生物密度是否异常高 */
export function isPlanktonDensityHigh(row: EntryRow): boolean {
  const density = parseFloat(String(row['密度计数'] || '0'))
  return !isNaN(density) && density > PLANKTON_DENSITY_HIGH
}

/** 获取采样编号关联的水质记录（消费者：plankton→water） */
export function getWaterForPlanktonSample(sampleCode: string): EntryRow[] {
  return listRows('water').filter((r) =>
    String(r['登记编号']).includes(sampleCode.substring(1, 5))
  )
}

/** 获取采样编号关联的土壤检测（消费者：plankton→soil） */
export function getSoilForPlanktonSample(sampleCode: string): EntryRow[] {
  return listRows('soil').filter((r) =>
    String(r['采样编号']).includes(sampleCode.substring(1, 5))
  )
}

/** 优势种群变化检测（转换者：plankton→自身趋势分析） */
export function planktonSpeciesDistribution(): Record<string, number> {
  const recs = listRows('plankton').filter((r) => r.status === '已确认')
  const dist: Record<string, number> = {}
  for (const r of recs) {
    const species = String(r['优势种群'] || '未知')
    dist[species] = (dist[species] || 0) + 1
  }
  return dist
}

/** 浮游生物综合生态指示（消费者-转换者） */
export function planktonEcologicalIndicator(sampleCode: string) {
  const planktonRecs = listRows('plankton').filter((r) => String(r['采样编号']).includes(sampleCode))
  const waterRecs = getWaterForPlanktonSample(sampleCode)
  const soilRecs = getSoilForPlanktonSample(sampleCode)
  const highDensity = planktonRecs.filter(isPlanktonDensityHigh).length
  return {
    sampleCode,
    planktonRecords: planktonRecs.length,
    highDensityAlerts: highDensity,
    waterRecords: waterRecs.length,
    soilRecords: soilRecs.length,
    speciesDist: planktonSpeciesDistribution(),
  }
}