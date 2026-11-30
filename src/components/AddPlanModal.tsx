import { useState } from 'react';
import { X } from 'lucide-react';

interface AddPlanModalProps {
  monthLabel: string;
  firstDateLabel: string;
  sixthDateLabel: string;
  onClose: () => void;
  onCreate: (payload: {
    name?: string;
    basePrincipal: number;
    autoLeverage2x: boolean;
    promoterReward: number;
    partnerReward: number;
  }) => void;
}

export function AddPlanModal({
  monthLabel,
  firstDateLabel,
  sixthDateLabel,
  onClose,
  onCreate,
}: AddPlanModalProps) {
  const [principalText, setPrincipalText] = useState('20000');
  const [planName, setPlanName] = useState('');
  const [autoLeverage2x, setAutoLeverage2x] = useState(true);
  const [promoterRewardText, setPromoterRewardText] = useState('3500');
  const [partnerRewardText, setPartnerRewardText] = useState('25000');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const basePrincipal = Number(principalText.replace(/[,，\s]/g, ''));
    const promoterReward = Number(promoterRewardText.replace(/[,，\s]/g, '') || '0');
    const partnerReward = Number(partnerRewardText.replace(/[,，\s]/g, '') || '0');

    if (!Number.isFinite(basePrincipal) || basePrincipal <= 0) {
      setError('请输入大于 0 的有效本金金额');
      return;
    }
    if (!Number.isFinite(promoterReward) || !Number.isFinite(partnerReward)) {
      setError('推荐奖励金额格式不正确');
      return;
    }

    onCreate({
      name: planName.trim() || undefined,
      basePrincipal,
      autoLeverage2x,
      promoterReward,
      partnerReward,
    });
    onClose();
  };

  const previewPrincipal = Number(principalText.replace(/[,，\s]/g, ''));
  const previewLeverage =
    Number.isFinite(previewPrincipal) && previewPrincipal > 0 ? previewPrincipal * 2 : 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-plan-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="add-plan-modal-title">新增 {monthLabel} 自定义本金方案</h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-hint">
              新方案会自动复用「{monthLabel}」全部每日行情与涨幅，立即生成普通/推广/合伙人三档完整收益表。
            </div>

            <div className="form-field">
              <label htmlFor="new-plan-principal">初始本金</label>
              <input
                id="new-plan-principal"
                className="form-input tabular-nums"
                value={principalText}
                autoFocus
                placeholder="例如：20000"
                onChange={(e) => {
                  setPrincipalText(e.target.value);
                  setError('');
                }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="new-plan-name">方案名称（可选）</label>
              <input
                id="new-plan-name"
                className="form-input"
                value={planName}
                placeholder="留空自动命名为「20,000 本金方案」"
                onChange={(e) => setPlanName(e.target.value)}
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoLeverage2x}
                onChange={(e) => setAutoLeverage2x(e.target.checked)}
              />
              <span>
                自动预填 2 倍增配规则（{firstDateLabel} +{previewLeverage.toLocaleString('en-US')}，{sixthDateLabel}收回）
              </span>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="form-field">
                <label htmlFor="promoter-reward">推广成员推荐奖励</label>
                <input
                  id="promoter-reward"
                  className="form-input tabular-nums"
                  value={promoterRewardText}
                  onChange={(e) => setPromoterRewardText(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="partner-reward">合伙人分享奖励</label>
                <input
                  id="partner-reward"
                  className="form-input tabular-nums"
                  value={partnerRewardText}
                  onChange={(e) => setPartnerRewardText(e.target.value)}
                />
              </div>
            </div>

            {error && (
              <div role="alert" style={{ color: '#b91c1c', fontSize: 12.5 }}>
                {error}
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn-outline" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn-primary">
              创建并切换
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
