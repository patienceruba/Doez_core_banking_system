import React, { useEffect, useState } from "react";

interface BrandLogoProps extends React.ImgHTMLAttributes<HTMLImageElement> {
    src: string;
    alt: string;
    removeBackground?: boolean;
}

/**
 * BrandLogo automatically detects and removes solid/flat background colors
 * (including solid black, solid white, or uniform flat backgrounds) from brand logos
 * using an HTML5 offscreen canvas with smooth anti-aliased edge feathering and boundary trimming.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
    src,
    alt,
    className = "",
    removeBackground = true,
    ...props
}) => {
    const [processedSrc, setProcessedSrc] = useState<string>(src);

    useEffect(() => {
        if (!src || !removeBackground) {
            setProcessedSrc(src);
            return;
        }

        let isMounted = true;
        const img = new Image();
        if (!src.startsWith("data:")) {
            img.crossOrigin = "anonymous";
        }

        img.onload = () => {
            if (!isMounted) return;
            try {
                const width = img.naturalWidth || img.width;
                const height = img.naturalHeight || img.height;
                if (!width || !height) {
                    setProcessedSrc(src);
                    return;
                }

                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d", { willReadFrequently: true });
                if (!ctx) {
                    setProcessedSrc(src);
                    return;
                }

                ctx.drawImage(img, 0, 0);
                const imgData = ctx.getImageData(0, 0, width, height);
                const data = imgData.data;

                // Corner pixel indices: (0,0), (w-1, 0), (0, h-1), (w-1, h-1)
                const cornerIndices = [
                    0,
                    (width - 1) * 4,
                    ((height - 1) * width) * 4,
                    ((height - 1) * width + width - 1) * 4,
                ];

                // If image already has significant transparent pixels, keep as-is or just trim
                let transparentCorners = 0;
                for (const idx of cornerIndices) {
                    if (data[idx + 3] < 35) transparentCorners++;
                }
                if (transparentCorners >= 2) {
                    setProcessedSrc(src);
                    return;
                }

                // Sample reference background color from top-left corner
                const bgR = data[0];
                const bgG = data[1];
                const bgB = data[2];
                const cornerBrightness = Math.max(bgR, bgG, bgB);
                const isDarkBg = cornerBrightness < 45;
                const isLightBg = bgR > 215 && bgG > 215 && bgB > 215;

                // Check corner consistency
                let matchingCorners = 1;
                for (let i = 1; i < cornerIndices.length; i++) {
                    const idx = cornerIndices[i];
                    const dist = Math.sqrt(
                        Math.pow(data[idx] - bgR, 2) +
                        Math.pow(data[idx + 1] - bgG, 2) +
                        Math.pow(data[idx + 2] - bgB, 2)
                    );
                    if (dist < 60) matchingCorners++;
                }

                // Remove background if corners match or if distinctly dark/white
                if (matchingCorners >= 2 || isDarkBg || isLightBg) {
                    const thresholdLow = isDarkBg ? 16 : 28;
                    const thresholdHigh = isDarkBg ? 48 : 65;

                    let minX = width;
                    let minY = height;
                    let maxX = 0;
                    let maxY = 0;

                    for (let i = 0; i < data.length; i += 4) {
                        const r = data[i];
                        const g = data[i + 1];
                        const b = data[i + 2];

                        let dist: number;
                        if (isDarkBg) {
                            dist = Math.max(r, g, b);
                        } else if (isLightBg) {
                            dist = 255 - Math.min(r, g, b);
                        } else {
                            dist = Math.sqrt(
                                Math.pow(r - bgR, 2) +
                                Math.pow(g - bgG, 2) +
                                Math.pow(b - bgB, 2)
                            );
                        }

                        if (dist <= thresholdLow) {
                            data[i + 3] = 0; // Completely transparent
                        } else if (dist < thresholdHigh) {
                            const factor = (dist - thresholdLow) / (thresholdHigh - thresholdLow);
                            data[i + 3] = Math.round(data[i + 3] * factor);
                            
                            const pixelIndex = i / 4;
                            const px = pixelIndex % width;
                            const py = Math.floor(pixelIndex / width);
                            if (px < minX) minX = px;
                            if (px > maxX) maxX = px;
                            if (py < minY) minY = py;
                            if (py > maxY) maxY = py;
                        } else {
                            const pixelIndex = i / 4;
                            const px = pixelIndex % width;
                            const py = Math.floor(pixelIndex / width);
                            if (px < minX) minX = px;
                            if (px > maxX) maxX = px;
                            if (py < minY) minY = py;
                            if (py > maxY) maxY = py;
                        }
                    }

                    ctx.putImageData(imgData, 0, 0);

                    // Crop to bounding box if valid
                    if (maxX > minX && maxY > minY) {
                        const pad = 8;
                        const cropX = Math.max(0, minX - pad);
                        const cropY = Math.max(0, minY - pad);
                        const cropW = Math.min(width - cropX, maxX - minX + pad * 2);
                        const cropH = Math.min(height - cropY, maxY - minY + pad * 2);

                        const croppedCanvas = document.createElement("canvas");
                        croppedCanvas.width = cropW;
                        croppedCanvas.height = cropH;
                        const croppedCtx = croppedCanvas.getContext("2d");
                        if (croppedCtx) {
                            croppedCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
                            setProcessedSrc(croppedCanvas.toDataURL("image/png"));
                            return;
                        }
                    }

                    setProcessedSrc(canvas.toDataURL("image/png"));
                } else {
                    setProcessedSrc(src);
                }
            } catch {
                setProcessedSrc(src);
            }
        };

        img.onerror = () => {
            if (isMounted) setProcessedSrc(src);
        };

        img.src = src;

        return () => {
            isMounted = false;
        };
    }, [src, removeBackground]);

    return (
        <img
            src={processedSrc}
            alt={alt}
            className={className}
            style={{ background: "transparent" }}
            {...props}
        />
    );
};
export default BrandLogo;
