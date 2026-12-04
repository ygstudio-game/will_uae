import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getNomodCheckoutSession } from "@/lib/nomod";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const applicationId = searchParams.get("applicationId");
    const email = searchParams.get("email")?.trim().toLowerCase();

    if (!applicationId && !email) {
      return NextResponse.json(
        { success: false, error: "applicationId or email parameter required" },
        { status: 400 }
      );
    }

    let application = null;

    if (applicationId) {
      application = await prisma.application.findUnique({
        where: { id: applicationId },
        include: {
          payments: {
            orderBy: { createdAt: "desc" },
          },
        },
      });
    }

    if (!application && email) {
      const account = await prisma.account.findUnique({
        where: { email },
        include: {
          applications: {
            orderBy: { createdAt: "desc" },
            include: {
              payments: {
                orderBy: { createdAt: "desc" },
              },
            },
          },
        },
      });

      if (account && account.applications.length > 0) {
        const latest = account.applications[0];
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
        if (latest.createdAt >= thirtyMinutesAgo) {
          application = latest;
        }
      }
    }

    if (!application) {
      return NextResponse.json(
        { success: false, error: "Application not found" },
        { status: 404 }
      );
    }

    let initialPayment = application.payments.find(
      (p) => p.milestone === "INITIAL_SERVICE_FEE"
    );

    let isPaid = initialPayment?.status === "COMPLETED";

    // Live Nomod API verification fallback if webhook hasn't arrived yet
    if (
      !isPaid &&
      initialPayment &&
      initialPayment.transactionRef &&
      !initialPayment.transactionRef.startsWith("NOMOD-INTENT-") &&
      !initialPayment.transactionRef.startsWith("SIM-NOMOD-") &&
      process.env.NOMOD_API_KEY
    ) {
      try {
        const nomodSession = await getNomodCheckoutSession(initialPayment.transactionRef);
        if (nomodSession?.paid) {
          initialPayment = await prisma.payment.update({
            where: { id: initialPayment.id },
            data: {
              status: "COMPLETED",
              amountAed: nomodSession.amount > 0 ? nomodSession.amount : initialPayment.amountAed,
            },
          });
          await prisma.auditEvent.create({
            data: {
              applicationId: application.id,
              actor: "Nomod Checkout Status API",
              action: "INITIAL_SERVICE_FEE_PAID",
              details: {
                checkoutId: initialPayment.transactionRef,
                amountAed: Number(initialPayment.amountAed),
              },
            },
          });
          isPaid = true;
        }
      } catch (verifyErr) {
        console.warn("[Nomod Status Verify Warning]:", verifyErr);
      }
    }

    return NextResponse.json({
      success: true,
      paid: isPaid,
      paymentStatus: initialPayment?.status || "PENDING",
      applicationId: application.id,
      packageType: application.packageType,
      transactionRef: initialPayment?.transactionRef || null,
      amountAed: initialPayment?.amountAed ? Number(initialPayment.amountAed) : null,
    });
  } catch (error: any) {
    console.error("[Checkout Status Error]:", error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}
