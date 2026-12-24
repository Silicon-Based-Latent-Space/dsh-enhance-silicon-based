/**
 * The editor uses the official Modal, Button, Input, Tag and icon primitives.
 * This sheet only lays out the feature-specific composition (sections,
 * folder rows, icon/color choice tiles) with host semantic tokens.
 */
export const styles = `
.wsed-dialog.wsed-dialog {
  width: min(640px, 100%);
  max-height: 100%;
}

.wsed-content.wsed-content {
  overflow-y: auto;
  overscroll-behavior: contain;
}

.wsed-form {
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
  padding-bottom: 4px;
}

.wsed-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.wsed-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 28px;
}

.wsed-section-title {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}

.wsed-folder-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.wsed-folder {
  display: flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  min-height: 44px;
  padding: 0 12px 0 14px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1);
}

.wsed-folder-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}

.wsed-folder-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
}

.wsed-folder-tag {
  flex: none;
}

.wsed-folder-remove {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}

.wsed-hint {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}

.wsed-add-row {
  display: flex;
  gap: 8px;
  min-width: 0;
}

.wsed-folder-input {
  flex: 1;
  min-width: 0;
}

.wsed-folder-missing {
  flex: none;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-warn-primary);
}

.wsed-name {
  width: 100%;
}

.wsed-icon-grid,
.wsed-color-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.wsed-icon-choice {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}

.wsed-icon-choice[aria-pressed='true'] {
  border: 1px solid var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  color: var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  background: var(--dsw-alias-interactive-bg-hover);
}

.wsed-color-choice {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 4px;
  border: 1px solid transparent;
  border-radius: 50%;
  corner-shape: round;
  background: transparent;
  cursor: pointer;
}

.wsed-color-choice[aria-pressed='true'] {
  border-color: var(--dsw-alias-state-business-primary);
}

.wsed-swatch {
  display: block;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--wsed-swatch-color);
  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);
}

.wsed-swatch[data-system='true'] {
  background: linear-gradient(
    135deg,
    var(--dsw-alias-label-tertiary) 0 50%,
    var(--dsw-alias-state-business-primary) 50% 100%
  );
}

.wsed-error {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}

@media (hover: hover) {
  .wsed-icon-choice:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }

  .wsed-icon-choice[aria-pressed='true']:hover {
    color: var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  }

  .wsed-folder-remove:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}

.wsed-icon-choice:focus-visible,
.wsed-color-choice:focus-visible,
.wsed-folder-remove:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

.wsed-icon-choice:disabled,
.wsed-color-choice:disabled,
.wsed-folder-remove:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (prefers-reduced-motion: reduce) {
  .wsed-icon-choice,
  .wsed-color-choice {
    transition: none;
  }
}

@media (max-width: 520px) {
  .wsed-form {
    gap: 20px;
  }

  .wsed-folder {
    padding-inline: 10px;
  }
}
`
