import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'soil'
export const ENTITY = '土壤检测'
export const NAME = '土壤检测'
export const OPERATION_TERM = "登记检测"
export const FIELDS = ["采样编号", "有机质", "重金属", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["采样编号", "有机质", "重金属"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记检测": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

// 重金属阈值
export const HEAVY_METAL_THRESHOLD = 100

/** 检查土壤样本重金属是否超标 */
export function isSoilHeavyMetalExceeding(row: EntryRow): boolean {
  const val = parseFloat(String(row['重金属'] || '0'))
  return !isNaN(val) && val > HEAVY_METAL_THRESHOLD
}

/** 获取与底泥记录断面关联的土壤检测（消费者：soil→sediment，按采样编号匹配） */
export function getSoilBySedimentSection(sectionCode: string): EntryRow[] {
  const sedimentRows = listRows('sediment').filter((r) => String(r['断面编号']).includes(sectionCode))
  const sampleIds = sedimentRows.map((r) => String(r['登记编号']))
  return listRows('soil').filter((r) =>
    sampleIds.some((sid) => String(r['采样编号']).includes(sid.substring(0, 5)))
  )
}

/** 获取土壤样本关联的分析报告（消费者：soil→lab） */
export function getLabReportsForSoil(sampleCode: string): EntryRow[] {
  return listRows('lab').filter((r) => String(r['样本编号']).includes(sampleCode.substring(0, 5)))
}