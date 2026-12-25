/* The only two settings this website needs.

   formEndpoint       The web app URL from Google Apps Script. It starts with
                      https://script.google.com/macros/s/ and ends with /exec
                      Setup steps: docs/LAUNCH-GUIDE.md
                      While it is empty, the form tells visitors that it is not
                      connected yet and sends nothing.

   gaMeasurementId    Your Google Analytics 4 measurement ID, such as G-AB12CD34EF.
                      While it is empty, no analytics code loads.            */
window.SITE_CONFIG = {
  formEndpoint: "",
  gaMeasurementId: ""
};
