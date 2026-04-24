document.addEventListener('change', (e) => {
  const select = e.target as HTMLElement;
  if (!(select instanceof HTMLSelectElement) || !select.classList.contains('pirec-ops-select')) return;

  const selectedOption = select.options[select.selectedIndex];
  const url = select.value;
  if (!url) return;

  if (selectedOption.dataset.action === 'delete') {
    const modalId = select.dataset.modalId;
    const modal = modalId ? document.getElementById(modalId) as HTMLDialogElement | null : null;
    if (modal) {
      const confirmBtn = modal.querySelector<HTMLAnchorElement>('.pirec-modal-confirm');
      if (confirmBtn) confirmBtn.href = url;
      modal.showModal();
    } else {
      window.location.href = url;
    }
    select.selectedIndex = 0;
  } else {
    window.location.href = url;
  }
});
