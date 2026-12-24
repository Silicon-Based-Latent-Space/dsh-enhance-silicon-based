/**
 * Official Modal / Input / Button / Tooltip primitives carry their own control
 * styles. This sheet mirrors the official Edit workspace layout for the name
 * field and folder list, then lays out the icon/color tiles using host tokens.
 */
export const styles = `
.wsed-dialog.wsed-dialog {
  width: min(480px, 100%);
  max-height: 100%;
}

.wsed-content.wsed-content {
  overflow-y: auto;
  overscroll-behavior: contain;
}

.wsed-form {
  min-width: 0;
  padding-bottom: 2px;
}

.wsed-name-input.wsed-name-input {
  width: 100%;
  box-sizing: border-box;
  height: 44px;
  padding: 7px 14px;
  border-radius: var(--dsw-radius-lg);
}

.wsed-field-label {
  margin: 16px 0 6px;
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
}

.wsed-hint {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}

.wsed-error {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}

.wsed-folder-list {
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-lg);
}

.wsed-folders {
  margin: 0;
  padding: 0;
  list-style: none;
}

.wsed-folder-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 6px 0 14px;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}

.wsed-folder-row + .wsed-folder-row,
.wsed-folders:not(:empty) + .wsed-add-row {
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.wsed-folder-icon {
  display: inline-flex;
  flex: none;
  color: var(--dsw-alias-menu-icon);
}

.wsed-folder {
  display: flex;
  flex: 1 1 0;
  align-items: baseline;
  min-width: 0;
  white-space: nowrap;
}

.wsed-folder-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wsed-folder-parent {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  text-overflow: ellipsis;
}

.wsed-folder-parent::before {
  padding: 0 4px;
  content: '·' / '';
}

.wsed-unavailable {
  display: inline-flex;
  flex: none;
  align-items: center;
  box-sizing: border-box;
  height: 16px;
  margin-inline-start: 8px;
  padding: 0 5px;
  border-radius: 999px;
  corner-shape: round;
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent);
  color: var(--dsw-alias-state-warn-label);
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
}

.wsed-folder-row[data-unavailable] .wsed-folder-icon {
  color: var(--dsw-alias-state-warn-primary);
}

.wsed-main-tag {
  flex: none;
  padding: 0 10px;
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
}

.wsed-remove-folder.wsed-remove-folder {
  flex: none;
  padding: 0 7px;
}

.wsed-add-folder.wsed-add-folder {
  width: 100%;
  min-height: 40px;
  padding: 0 14px;
  justify-content: flex-start;
  border-radius: 0;
}

.wsed-add-folder:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}

.wsed-appearance {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.wsed-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.wsed-section + .wsed-section {
  margin-top: 16px;
}

.wsed-section-title {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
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

@media (hover: hover) {
  .wsed-icon-choice:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }

  .wsed-icon-choice[aria-pressed='true']:hover {
    color: var(--wsed-choice-color, var(--dsw-alias-state-business-primary));
  }
}

.wsed-icon-choice:focus-visible,
.wsed-color-choice:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

.wsed-icon-choice:disabled,
.wsed-color-choice:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (pointer: coarse) {
  .wsed-name-input input {
    font-size: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wsed-icon-choice,
  .wsed-color-choice {
    transition: none;
  }
}
`
