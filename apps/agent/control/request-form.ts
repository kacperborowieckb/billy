export const formOf = async (request: Request) => {
  const form = new URLSearchParams();
  for (const [name, value] of await request.formData()) {
    if (typeof value === "string") {
      form.append(name, value);
    }
  }
  return form;
};
