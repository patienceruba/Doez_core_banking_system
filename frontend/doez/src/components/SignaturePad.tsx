import React, { useRef, useState, useEffect } from "react";
import { Button } from "./ui";
import { useLanguage } from "../context/LanguageContext";

interface SignaturePadProps {
    onSave: (dataUrl: string) => void;
    onCancel: () => void;
    initialData?: string | null;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({ onSave, onCancel, initialData }) => {
    const { t } = useLanguage();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [hasDrawn, setHasDrawn] = useState(false);
    const [mode, setMode] = useState<"draw" | "upload">("draw");
    const [uploadedImage, setUploadedImage] = useState<string | null>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        // High DPI canvas rendering
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);

        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        if (initialData && mode === "draw") {
            const img = new Image();
            img.onload = () => {
                ctx.drawImage(img, 0, 0, rect.width, rect.height);
                setHasDrawn(true);
            };
            img.src = initialData;
        }
    }, [mode, initialData]);

    const getCanvasCoordinates = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return { x: 0, y: 0 };
        const rect = canvas.getBoundingClientRect();

        if ("touches" in e) {
            const touch = e.touches[0];
            return {
                x: touch.clientX - rect.left,
                y: touch.clientY - rect.top,
            };
        }
        return {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
        };
    };

    const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
        setIsDrawing(true);
        const { x, y } = getCanvasCoordinates(e);
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.beginPath();
        ctx.moveTo(x, y);
    };

    const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
        if (!isDrawing) return;
        const { x, y } = getCanvasCoordinates(e);
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.lineTo(x, y);
        ctx.stroke();
        setHasDrawn(true);
    };

    const stopDrawing = () => {
        setIsDrawing(false);
    };

    const clearCanvas = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
        setHasDrawn(false);
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const result = reader.result as string;
            setUploadedImage(result);
        };
        reader.readAsDataURL(file);
    };

    const handleSave = () => {
        if (mode === "upload") {
            if (uploadedImage) onSave(uploadedImage);
        } else {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const dataUrl = canvas.toDataURL("image/png");
            onSave(dataUrl);
        }
    };

    return (
        <div className="space-y-4">
            {/* Mode Switcher */}
            <div className="flex gap-2 p-1 bg-paper-3 rounded-lg text-xs font-medium">
                <button
                    type="button"
                    onClick={() => setMode("draw")}
                    className={`flex-1 py-1.5 rounded-md transition ${
                        mode === "draw" ? "bg-paper-2 text-accent shadow-xs font-bold" : "text-ink-2"
                    }`}
                >
                     {t("Draw Digital Signature")}
                </button>
                <button
                    type="button"
                    onClick={() => setMode("upload")}
                    className={`flex-1 py-1.5 rounded-md transition ${
                        mode === "upload" ? "bg-paper-2 text-accent shadow-xs font-bold" : "text-ink-2"
                    }`}
                >
                     {t("Upload Scanned Signature")}
                </button>
            </div>

            {mode === "draw" ? (
                <div>
                    <div className="border-2 border-dashed border-rule-2 rounded-xl bg-paper-3 p-2 relative overflow-hidden">
                        <canvas
                            ref={canvasRef}
                            className="w-full h-44 bg-paper-2 rounded-lg cursor-crosshair touch-none"
                            onMouseDown={startDrawing}
                            onMouseMove={draw}
                            onMouseUp={stopDrawing}
                            onMouseLeave={stopDrawing}
                            onTouchStart={startDrawing}
                            onTouchMove={draw}
                            onTouchEnd={stopDrawing}
                        />
                        <div className="absolute bottom-4 left-4 right-4 pointer-events-none flex justify-between items-center text-[11px] text-muted border-t border-rule pt-1">
                            <span>{t("Sign on the line above")}</span>
                            <span>{t("Authorized Specimen")}</span>
                        </div>
                    </div>
                    <div className="flex justify-between items-center mt-2">
                        <span className="text-xs text-muted">
                            {t("Use mouse, trackpad, or stylus to draw signature")}
                        </span>
                        <button
                            type="button"
                            onClick={clearCanvas}
                            className="text-xs text-red-600 hover:text-red-700 font-medium"
                        >
                            {t("Clear Signature")}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    <div className="border-2 border-dashed border-rule-2 rounded-xl p-6 text-center hover:border-indigo-400 transition bg-paper-3/50">
                        {uploadedImage ? (
                            <div className="space-y-3">
                                <img
                                    src={uploadedImage}
                                    alt={t("Uploaded Signature")}
                                    className="max-h-32 mx-auto rounded border border-rule bg-paper-2 p-2 shadow-xs"
                                />
                                <button
                                    type="button"
                                    onClick={() => setUploadedImage(null)}
                                    className="text-xs text-red-600 hover:underline"
                                >
                                    {t("Choose different file")}
                                </button>
                            </div>
                        ) : (
                            <label className="cursor-pointer block space-y-2">
                                <div className="text-3xl"></div>
                                <p className="text-sm font-medium text-ink-2">{t("Click to upload signature scan")}</p>
                                <p className="text-xs text-muted">{t("PNG, JPG or WEBP (Transparent background recommended)")}</p>
                                <input
                                    type="file"
                                    accept="image/*"
                                    onChange={handleFileUpload}
                                    className="hidden"
                                />
                            </label>
                        )}
                    </div>
                </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                <Button variant="ghost" onClick={onCancel}>
                    {t("Cancel")}
                </Button>
                <Button
                    onClick={handleSave}
                    disabled={mode === "draw" ? !hasDrawn : !uploadedImage}
                >
                    {t("Save Specimen Signature")}
                </Button>
            </div>
        </div>
    );
};
