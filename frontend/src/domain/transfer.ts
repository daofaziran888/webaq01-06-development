import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

export const MODULE = 'transfer'
export const ENTITY = '样品流转'
export const NAME = '样品流转'
export const OPERATION_TERM = "登记流转"
export const FIELDS = ["样品编号", "接收单位", "送样日期", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["样品编号", "接收单位", "送样日期"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记流转": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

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

/** 获取样品关联的水质记录（消费者：transfer→water） */
export function getWaterForTransferSample(sampleCode: string): EntryRow[] {
  return listRows('water').filter((r) =>
    String(r['登记编号']).includes(sampleCode.substring(0, 5))
  )
}

/** 获取样品关联的分析报告（消费者：transfer→lab） */
export function getLabForTransferSample(sampleCode: string): EntryRow[] {
  return listRows('lab').filter((r) =>
    String(r['样本编号']).includes(sampleCode.substring(0, 6))
  )
}

/** 获取样品关联的土壤检测（消费者：transfer→soil） */
export function getSoilForTransferSample(sampleCode: string): EntryRow[] {
  return listRows('soil').filter((r) =>
    String(r['采样编号']).includes(sampleCode.substring(0, 5))
  )
}

/** 样品流转确认时更新样品追溯（写入者：transfer→trace-internal） */
export function buildSampleTrace(sampleCode: string) {
  const transferRecs = listRows('transfer').filter((r) =>
    String(r['样品编号']).includes(sampleCode)
  )
  const waterRecs = getWaterForTransferSample(sampleCode)
  const labRecs = getLabForTransferSample(sampleCode)
  const soilRecs = getSoilForTransferSample(sampleCode)

  return {
    sampleCode,
    transfers: transferRecs.map((t) => ({
      id: t.id,
      receiver: t['接收单位'],
      date: t['送样日期'],
      status: t.status,
    })),
    totalTransferSteps: transferRecs.length,
    hasWaterData: waterRecs.length > 0,
    hasLabReport: labRecs.length > 0,
    hasSoilData: soilRecs.length > 0,
    currentLocation: transferRecs.length > 0
      ? transferRecs[transferRecs.length - 1]['接收单位']
      : '未流转',
  }
}

/** 样品流转确认后触发标样核查（写入者：transfer→calibration） */
export function suggestCalibrationForSample(sampleCode: string): EntryRow | null {
  const transfers = listRows('transfer').filter((r) =>
    String(r['样品编号']).includes(sampleCode) && r.status === '已确认'
  )
  if (transfers.length === 0) return null

  const calRows = listRows('calibration')
  const id = Math.max(0, ...calRows.map((r) => Number(r.id) || 0)) + 1
  const cal: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: false,
    标样编号: `CAL-${sampleCode.substring(0, 8)}`,
    标样浓度: '待测定',
    核查结果: '未核查',
    登记编号: `CALI-${String(id).padStart(4, '0')}`,
    负责人: transfers[transfers.length - 1]['负责人'] || '质控组',
    生效版本: `v1.${id}`,
    附注: `由样品流转#${transfers[transfers.length - 1].id}建议核查`,
  }
  saveRows('calibration', [...calRows, cal])
  return cal
}