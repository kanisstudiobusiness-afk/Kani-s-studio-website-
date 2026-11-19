
const { transporter } = require("../config/mail");

const sendEmail = async ({ to, subject, html }) => {
    try {
        const result = await transporter.sendMail({
            from: process.env.MAIL_FROM,
            to,
            subject,
            html,
        });

        console.log("Email sent:", result.messageId);
        return result;
    } catch (error) {
        console.error("Email sending failed:", error.message);
        throw error;
    }
};

module.exports = { sendEmail };

