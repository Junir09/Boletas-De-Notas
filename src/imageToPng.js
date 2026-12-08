export function imageFileToPng(file, maxWidth, maxHeight) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('El archivo seleccionado no es una imagen válida.'));
        return;
      }

      const image = new Image();
      image.onerror = () => reject(new Error('No se pudo cargar la imagen seleccionada.'));
      image.onload = () => {
        const { naturalWidth, naturalHeight } = image;
        if (!naturalWidth || !naturalHeight) {
          reject(new Error('La imagen seleccionada no tiene dimensiones válidas.'));
          return;
        }

        const scale = Math.min(1, maxWidth / naturalWidth, maxHeight / naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('No se pudo preparar la imagen seleccionada.'));
          return;
        }

        try {
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        } catch (error) {
          reject(error);
        }
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
