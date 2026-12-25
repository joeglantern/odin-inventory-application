// Catches empty required fields before the form is sent, with the same words the server uses.
// Without this script the server still checks everything and answers with the same errors.
for (const form of document.querySelectorAll("form[data-check]")) {
  form.addEventListener("submit", (event) => {
    let first = null;
    for (const field of form.querySelectorAll("[required][data-empty]")) {
      const box = field.closest(".field");
      let error = box.querySelector(".error");
      if (field.value.trim()) {
        if (error?.dataset.client) error.remove();
        continue;
      }
      if (!error) {
        error = document.createElement("p");
        error.className = "error";
        error.id = `${field.id}-error`;
        error.dataset.client = "yes";
        box.append(error);
      }
      error.textContent = field.dataset.empty;
      box.classList.add("bad");
      field.setAttribute("aria-invalid", "true");
      const ids = new Set((field.getAttribute("aria-describedby") || "").split(" ").filter(Boolean));
      ids.add(error.id);
      field.setAttribute("aria-describedby", [...ids].join(" "));
      first ??= field;
    }
    if (first) {
      event.preventDefault();
      first.focus();
    }
  });
}
